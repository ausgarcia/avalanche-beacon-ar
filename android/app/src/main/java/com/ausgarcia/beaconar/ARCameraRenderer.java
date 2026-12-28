package com.ausgarcia.beaconar;

import android.content.Context;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.os.SystemClock;
import android.view.Display;
import android.view.Surface;
import android.view.WindowManager;

import com.google.ar.core.Camera;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import com.google.ar.core.Plane;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Minimal OpenGL ES 2.0 renderer that displays the live ARCore camera feed
 * behind the transparent Capacitor WebView and streams 6DoF pose + matrices to JS.
 */
public class ARCameraRenderer implements GLSurfaceView.Renderer {

    public interface PoseListener {
        void onPose(
            float[] translation,
            float[] rotationQuat,
            String trackingState,
            float groundY,
            float[] viewMatrix,
            float[] projectionMatrix
        );
    }

    private static final String VERTEX_SHADER =
        "attribute vec4 a_Position;\n" +
        "attribute vec2 a_TexCoord;\n" +
        "varying vec2 v_TexCoord;\n" +
        "void main() {\n" +
        "  gl_Position = a_Position;\n" +
        "  v_TexCoord = a_TexCoord;\n" +
        "}\n";

    private static final String FRAGMENT_SHADER =
        "#extension GL_OES_EGL_image_external : require\n" +
        "precision mediump float;\n" +
        "varying vec2 v_TexCoord;\n" +
        "uniform samplerExternalOES sTexture;\n" +
        "void main() {\n" +
        "  gl_FragColor = texture2D(sTexture, v_TexCoord);\n" +
        "}\n";

    private static final float[] QUAD_COORDS = new float[] {
        -1.0f, -1.0f,
        -1.0f, +1.0f,
        +1.0f, -1.0f,
        +1.0f, +1.0f
    };

    private final Context context;
    private final Session session;
    private final PoseListener poseListener;

    private final FloatBuffer quadCoords;
    private final FloatBuffer quadTexCoords;
    private final float[] viewMatrix = new float[16];
    private final float[] projMatrix = new float[16];

    private int cameraTextureId = -1;
    private int program = 0;
    private int posAttrib = 0;
    private int texAttrib = 0;

    private int viewportWidth = 1;
    private int viewportHeight = 1;
    private boolean viewportChanged = true;
    private long lastEmitMs = 0;
    private float estimatedGroundY = -1.25f;
    private boolean hasInitialGround = false;
    private boolean hasPlaneGround = false;

    public ARCameraRenderer(Context context, Session session, PoseListener poseListener) {
        this.context = context;
        this.session = session;
        this.poseListener = poseListener;

        quadCoords = ByteBuffer.allocateDirect(QUAD_COORDS.length * 4)
            .order(ByteOrder.nativeOrder())
            .asFloatBuffer();
        quadCoords.put(QUAD_COORDS);
        quadCoords.position(0);

        quadTexCoords = ByteBuffer.allocateDirect(QUAD_COORDS.length * 4)
            .order(ByteOrder.nativeOrder())
            .asFloatBuffer();
    }

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0.03f, 0.05f, 0.08f, 1.0f);

        int[] textures = new int[1];
        GLES20.glGenTextures(1, textures, 0);
        cameraTextureId = textures[0];

        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);

        int vs = compileShader(GLES20.GL_VERTEX_SHADER, VERTEX_SHADER);
        int fs = compileShader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT_SHADER);
        program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, vs);
        GLES20.glAttachShader(program, fs);
        GLES20.glLinkProgram(program);

        posAttrib = GLES20.glGetAttribLocation(program, "a_Position");
        texAttrib = GLES20.glGetAttribLocation(program, "a_TexCoord");

        session.setCameraTextureName(cameraTextureId);
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int width, int height) {
        viewportWidth = Math.max(1, width);
        viewportHeight = Math.max(1, height);
        viewportChanged = true;
        GLES20.glViewport(0, 0, viewportWidth, viewportHeight);
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);

        try {
            if (viewportChanged) {
                int rotation = getDisplayRotation();
                session.setDisplayGeometry(rotation, viewportWidth, viewportHeight);
                viewportChanged = false;
            }

            Frame frame = session.update();
            Camera camera = frame.getCamera();

            if (frame.hasDisplayGeometryChanged() || quadTexCoords.get(0) == 0f && quadTexCoords.get(1) == 0f) {
                frame.transformCoordinates2d(
                    Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
                    quadCoords,
                    Coordinates2d.TEXTURE_NORMALIZED,
                    quadTexCoords
                );
            }

            // Draw live camera background
            if (frame.getTimestamp() != 0) {
                GLES20.glDisable(GLES20.GL_DEPTH_TEST);
                GLES20.glDepthMask(false);
                GLES20.glUseProgram(program);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
                GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId);

                quadCoords.position(0);
                quadTexCoords.position(0);
                GLES20.glVertexAttribPointer(posAttrib, 2, GLES20.GL_FLOAT, false, 0, quadCoords);
                GLES20.glVertexAttribPointer(texAttrib, 2, GLES20.GL_FLOAT, false, 0, quadTexCoords);
                GLES20.glEnableVertexAttribArray(posAttrib);
                GLES20.glEnableVertexAttribArray(texAttrib);
                GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
                GLES20.glDisableVertexAttribArray(posAttrib);
                GLES20.glDisableVertexAttribArray(texAttrib);
                GLES20.glDepthMask(true);
            }

            long nowMs = SystemClock.uptimeMillis();
            if (nowMs - lastEmitMs >= 33) {
                lastEmitMs = nowMs;
                Pose pose = camera.getDisplayOrientedPose();
                float[] t = pose.getTranslation();
                float[] q = pose.getRotationQuaternion();
                camera.getViewMatrix(viewMatrix, 0);
                camera.getProjectionMatrix(projMatrix, 0, 0.1f, 120.0f);

                if (camera.getTrackingState() == TrackingState.TRACKING) {
                    updateGroundEstimate(t[1]);
                }

                poseListener.onPose(
                    t,
                    q,
                    camera.getTrackingState().name(),
                    estimatedGroundY,
                    viewMatrix.clone(),
                    projMatrix.clone()
                );
            }
        } catch (Throwable ignored) {
            // Avoid crashing GL thread on transient ARCore lifecycle states
        }
    }

    private void updateGroundEstimate(float cameraY) {
        float lowestPlaneY = Float.MAX_VALUE;
        for (Plane plane : session.getAllTrackables(Plane.class)) {
            if (plane.getTrackingState() == TrackingState.TRACKING
                && plane.getType() == Plane.Type.HORIZONTAL_UPWARD_FACING) {
                float py = plane.getCenterPose().ty();
                if (py < cameraY - 0.35f && py < lowestPlaneY) {
                    lowestPlaneY = py;
                }
            }
        }
        if (lowestPlaneY < Float.MAX_VALUE) {
            estimatedGroundY = lowestPlaneY;
            hasPlaneGround = true;
            hasInitialGround = true;
        } else if (!hasPlaneGround && !hasInitialGround) {
            estimatedGroundY = cameraY - 1.25f;
            hasInitialGround = true;
        }
    }

    private int getDisplayRotation() {
        WindowManager wm = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        if (wm == null) return Surface.ROTATION_0;
        @SuppressWarnings("deprecation")
        Display display = wm.getDefaultDisplay();
        return display != null ? display.getRotation() : Surface.ROTATION_0;
    }

    private static int compileShader(int type, String code) {
        int shader = GLES20.glCreateShader(type);
        GLES20.glShaderSource(shader, code);
        GLES20.glCompileShader(shader);
        return shader;
    }
}
