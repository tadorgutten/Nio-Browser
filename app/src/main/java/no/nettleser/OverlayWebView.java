package no.nettleser;

import android.content.Context;
import android.view.MotionEvent;
import android.webkit.WebView;

/**
 * Gjennomsiktig WebView med glassbaren. Den dekker hele skjermen, men tar bare
 * imot trykk innenfor områdene baren melder fra om. Alt annet går videre til
 * nettsiden under.
 */
public class OverlayWebView extends WebView {

    private float[][] hit = new float[0][];
    private boolean passThrough = false;

    public OverlayWebView(Context context) {
        super(context);
    }

    public void setHitRects(float[][] rects) {
        hit = rects;
    }

    private boolean inside(float x, float y) {
        for (float[] r : hit) {
            if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) return true;
        }
        return false;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
            passThrough = !inside(e.getX(), e.getY());
        }
        if (passThrough) return false;
        return super.dispatchTouchEvent(e);
    }
}
