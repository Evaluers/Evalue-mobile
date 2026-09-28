package com.evaluers.evalue;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * MainActivity — the whole Evalue app is the bundled web app (assets/evalue/)
 * shown in a lockable WebView. No INTERNET permission: the app is fully
 * offline by construction.
 *
 * Native bridges exposed to JS as window.EvalueNative:
 *   - saveText(name, mime, text)  → writes a file into the public Downloads
 *     folder (MediaStore on Q+, legacy path before Q). Used by app.js for the
 *     JSON backup + spreadsheet exports, since blob downloads don't work in
 *     a WebView.
 *   - toast(msg)                  → native toast.
 *   - version()                   → bridge version string.
 */
public class MainActivity extends Activity {

  private static final int REQ_FILE_CHOOSER = 42;

  private WebView web;
  private NativeBridge bridge;
  private ValueCallback<Uri[]> pendingFileChooser;

  @SuppressLint("SetJavaScriptEnabled")
  @Override protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    web = new WebView(this);
    setContentView(web);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);          // localStorage persists in app data
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);            // file:// assets only, no network
    s.setAllowContentAccess(false);
    s.setBlockNetworkLoads(true);          // hard-block any network attempt
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setCacheMode(WebSettings.LOAD_NO_CACHE);
    s.setTextZoom(100);                    // ignore system font scaling for layout stability

    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
        Uri u = req.getUrl();
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        // Only our own asset root may load. Everything else (links, iframes,
        // service-worker registration) is refused — keeps the app hermetic.
        return !(scheme.equals("file") && u.getPath() != null
            && u.getPath().startsWith("/android_asset/"));
      }
      // The PWA registers a service worker; inside a file:// WebView this
      // always fails — silence the error so the app boots cleanly.
      @Override public void onReceivedError(WebView v, WebResourceRequest req, android.webkit.WebResourceError err) {
        // no-op: offline app, nothing to recover into
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      // Enable <input type=file> (used by the Data tab's JSON import).
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                                 FileChooserParams params) {
        if (pendingFileChooser != null) pendingFileChooser.onReceiveValue(null);
        pendingFileChooser = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
          startActivityForResult(Intent.createChooser(intent, "Import backup"), REQ_FILE_CHOOSER);
        } catch (android.content.ActivityNotFoundException e) {
          pendingFileChooser = null;
          return false;
        }
        return true;
      }
    });

    bridge = new NativeBridge(this);
    web.addJavascriptInterface(bridge, "EvalueNative");

    // assets.srcDirs points at the evalue_mobile/ folder itself, so its
    // contents (index.html, js/, css/…) sit at the asset ROOT.
    web.loadUrl("file:///android_asset/index.html");
  }

  /** File-picker result → hand the chosen URI(s) back to the WebView. */
  @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == REQ_FILE_CHOOSER && pendingFileChooser != null) {
      Uri[] results = null;
      if (resultCode == RESULT_OK && data != null && data.getData() != null) {
        results = new Uri[]{ data.getData() };
      }
      pendingFileChooser.onReceiveValue(results);
      pendingFileChooser = null;
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  /** Back button walks WebView history inside the app instead of exiting. */
  @Override public void onBackPressed() {
    if (web != null && web.canGoBack()) web.goBack();
    else super.onBackPressed();
  }

  @Override protected void onDestroy() {
    if (web != null) web.destroy();
    super.onDestroy();
  }

  /** JS bridge — every @JavascriptInterface method runs on a JS thread. */
  public static class NativeBridge {
    private final Activity activity;

    NativeBridge(Activity activity) { this.activity = activity; }

    @JavascriptInterface
    public String version() { return "1"; }

    @JavascriptInterface
    public void toast(String msg) {
      activity.runOnUiThread(() ->
          Toast.makeText(activity, msg, Toast.LENGTH_SHORT).show());
    }

    /**
     * Save UTF-8 text to the public Downloads folder and return the absolute
     * path (or "downloads://<displayName>" on failure paths where only the
     * MediaStore row exists). Returns "ERR: <reason>" on failure.
     */
    @JavascriptInterface
    public String saveText(String name, String mime, String text) {
      try {
        if (name == null || name.isEmpty()) return "ERR: empty name";
        String safeName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        byte[] bytes = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ContentValues cv = new ContentValues();
          cv.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
          cv.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty()
              ? "application/octet-stream" : mime);
          Uri uri = activity.getContentResolver()
              .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
          if (uri == null) return "ERR: could not create download entry";
          try (OutputStream os = activity.getContentResolver().openOutputStream(uri)) {
            if (os == null) return "ERR: output stream unavailable";
            os.write(bytes);
          }
          return "downloads://" + safeName;
        }

        // Legacy path (Android 7–9): the public Downloads dir would need a
        // runtime storage grant, so use the app's own private folder instead —
        // reachable over USB / "Files → this app". Keeps the app permission-free.
        java.io.File dir = new java.io.File(activity.getExternalFilesDir(null), "Download");
        if (!dir.exists() && !dir.mkdirs()) return "ERR: cannot create export folder";
        java.io.File out = new java.io.File(dir, safeName);
        // de-dupe: DownloadManager-style " (1)" suffixing
        int n = 1;
        while (out.exists()) {
          int dot = safeName.lastIndexOf('.');
          String base = dot > 0 ? safeName.substring(0, dot) : safeName;
          String ext = dot > 0 ? safeName.substring(dot) : "";
          out = new java.io.File(dir, base + " (" + n + ")" + ext);
          n++;
        }
        try (java.io.FileOutputStream fos = new java.io.FileOutputStream(out)) {
          fos.write(bytes);
        }
        return out.getAbsolutePath();
      } catch (Exception e) {
        return "ERR: " + e.getClass().getSimpleName() + ": " + e.getMessage();
      }
    }
  }
}
