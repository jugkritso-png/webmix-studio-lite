package io.github.jugkritsopng.webmixlite;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // keep the page's renderer at full priority while another app is in front,
        // so Program keeps being drawn, recorded and streamed
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        // the "WebMix is running" notification needs this on Android 13+
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7001);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        // started (again) while in front, with camera / microphone as soon as the page has been allowed them
        LiveService.start(this);
    }

    @Override
    public void onDestroy() {
        LiveService.stop(this);
        super.onDestroy();
    }
}
