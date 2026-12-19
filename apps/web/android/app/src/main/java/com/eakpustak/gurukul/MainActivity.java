package com.eakpustak.gurukul;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhonePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The list of recent apps shows no child's details. Screenshots still work.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false);
        // The pages are the website's: keep them clear of the clock, the camera cut-out, the
        // navigation bar and the keyboard here, so no page has to know about them.
        View frame = (View) getBridge().getWebView().getParent();
        ViewCompat.setOnApplyWindowInsetsListener(frame, (view, insets) -> {
            Insets safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
