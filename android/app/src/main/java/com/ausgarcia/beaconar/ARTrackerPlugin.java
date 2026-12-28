package com.ausgarcia.beaconar;

import android.Manifest;
import android.app.Activity;
import android.graphics.Color;
import android.opengl.GLSurfaceView;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Config;
import com.google.ar.core.Session;

/**
 * Native Android ARCore plugin for Capacitor.
 * Runs an ARCore GLSurfaceView directly behind the transparent WebView and emits
 * 6DoF pose + view/projection matrices at ~30 Hz via "poseUpdate".
 */
@CapacitorPlugin(
    name = "ARTracker",
    permissions = {
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera")
    }
)
public class ARTrackerPlugin extends Plugin {

    private Session arSession;
    private GLSurfaceView glSurfaceView;
    private boolean userRequestedInstall = true;
    private boolean sessionRunning = false;

    @PluginMethod
    public void isSupported(PluginCall call) {
        try {
            ArCoreApk.getInstance().checkAvailabilityAsync(getContext(), availability -> {
                JSObject ret = new JSObject();
                boolean supported = availability.isSupported();
                ret.put("supported", supported);
                if (!supported) {
                    ret.put("reason", "ARCore unsupported (" + availability.name() + ")");
                }
                call.resolve(ret);
            });
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("reason", t.getMessage() != null ? t.getMessage() : "ARCore check failed");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void startSession(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermCallback");
            return;
        }
        startSessionInternal(call);
    }

    @PermissionCallback
    private void cameraPermCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            startSessionInternal(call);
        } else {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "Camera permission denied — using Virtual Walk simulator");
            call.resolve(ret);
        }
    }

    private void startSessionInternal(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "Activity unavailable");
            call.resolve(ret);
            return;
        }

        activity.runOnUiThread(() -> {
            JSObject ret = new JSObject();
            try {
                ArCoreApk.InstallStatus installStatus =
                    ArCoreApk.getInstance().requestInstall(activity, userRequestedInstall);
                if (installStatus == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    userRequestedInstall = false;
                    ret.put("started", false);
                    ret.put("reason", "Install Google Play Services for AR and retry");
                    call.resolve(ret);
                    return;
                }

                teardownSessionOnUiThread();

                Session session = new Session(activity);
                Config config = new Config(session);
                config.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
                config.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
                config.setFocusMode(Config.FocusMode.AUTO);
                session.configure(config);
                session.resume();

                GLSurfaceView glView = new GLSurfaceView(activity);
                glView.setPreserveEGLContextOnPause(true);
                glView.setEGLContextClientVersion(2);
                glView.setEGLConfigChooser(8, 8, 8, 8, 16, 0);

                ARCameraRenderer renderer = new ARCameraRenderer(
                    activity,
                    session,
                    (t, q, trackingState, groundY, viewMtx, projMtx) -> emitPose(
                        t, q, trackingState, groundY, viewMtx, projMtx
                    )
                );
                glView.setRenderer(renderer);
                glView.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);

                WebView webView = getBridge().getWebView();
                ViewGroup parent = (ViewGroup) webView.getParent();
                FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                );
                parent.addView(glView, 0, params);

                webView.setBackgroundColor(Color.TRANSPARENT);
                webView.bringToFront();

                arSession = session;
                glSurfaceView = glView;
                sessionRunning = true;

                ret.put("started", true);
                call.resolve(ret);
            } catch (Throwable t) {
                teardownSessionOnUiThread();
                ret.put("started", false);
                ret.put("reason", t.getMessage() != null ? t.getMessage() : "ARCore failed to start");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                teardownSessionOnUiThread();
                call.resolve();
            });
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void resetOrigin(PluginCall call) {
        call.resolve();
    }

    private void emitPose(
        float[] t,
        float[] q,
        String trackingState,
        float groundY,
        float[] viewMtx,
        float[] projMtx
    ) {
        JSObject pos = new JSObject();
        pos.put("x", t[0]);
        pos.put("y", t[1]);
        pos.put("z", t[2]);

        JSObject rot = new JSObject();
        rot.put("x", q[0]);
        rot.put("y", q[1]);
        rot.put("z", q[2]);
        rot.put("w", q[3]);

        JSArray viewArr = new JSArray();
        JSArray projArr = new JSArray();
        try {
            for (int i = 0; i < 16; i++) {
                viewArr.put((double) viewMtx[i]);
                projArr.put((double) projMtx[i]);
            }
        } catch (org.json.JSONException ignored) {
            return;
        }

        JSObject payload = new JSObject();
        payload.put("position", pos);
        payload.put("rotation", rot);
        payload.put("trackingState", trackingState);
        payload.put("groundY", groundY);
        payload.put("viewMatrix", viewArr);
        payload.put("projectionMatrix", projArr);

        notifyListeners("poseUpdate", payload);
    }

    private void teardownSessionOnUiThread() {
        sessionRunning = false;
        if (glSurfaceView != null) {
            glSurfaceView.onPause();
            ViewGroup parent = (ViewGroup) glSurfaceView.getParent();
            if (parent != null) {
                parent.removeView(glSurfaceView);
            }
            glSurfaceView = null;
        }
        if (arSession != null) {
            try {
                arSession.pause();
                arSession.close();
            } catch (Throwable ignored) {
            }
            arSession = null;
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(Color.parseColor("#070c14"));
        }
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (sessionRunning) {
            if (glSurfaceView != null) glSurfaceView.onPause();
            if (arSession != null) {
                try {
                    arSession.pause();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (sessionRunning) {
            if (arSession != null) {
                try {
                    arSession.resume();
                } catch (Throwable ignored) {
                }
            }
            if (glSurfaceView != null) glSurfaceView.onResume();
        }
    }

    @Override
    protected void handleOnDestroy() {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(this::teardownSessionOnUiThread);
        }
        super.handleOnDestroy();
    }
}
