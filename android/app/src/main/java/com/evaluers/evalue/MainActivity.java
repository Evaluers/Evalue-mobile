package com.evaluers.evalue;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * MainActivity — the whole Evalue app is the bundled web app shown in a
 * lockable WebView. No INTERNET permission: the app is fully offline by
 * construction.
 *
 * Native bridges exposed to JS as window.EvalueNative:
 *   - saveText(name, mime, text)  → writes a file into the public Downloads
 *     folder (MediaStore on Q+, legacy path before Q). Used by app.js for the
 *     JSON backup + spreadsheet exports, since blob downloads don't work in
 *     a WebView.
 *   - toast(msg)                  → native toast.
 *   - version()                   → bridge version string.
 *
 * The entry page is resolved at runtime by probing the asset tree rather than
 * hard-coded. The web app is bundled by mapping evalue_mobile/ onto the asset
 * root, which is easy to get subtly wrong (a wrong path fails to a blank
 * "can't load" screen with no clue as to why), so we find index.html instead
 * of assuming where it lives.
 */
public class MainActivity extends Activity {

  private static final String TAG = "Evalue";
  private static final int REQ_FILE_CHOOSER = 42;

  private WebView web;
  private NativeBridge bridge;
  private ValueCallback<Uri[]> pendingFileChooser;
  private String entryPath = "index.html";
  private boolean bootStamped;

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

    entryPath = resolveEntryPath();

    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
        Uri u = req.getUrl();
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        // Only our own asset root may load. Everything else (links, iframes,
        // service-worker registration) is refused — keeps the app hermetic.
        return !(scheme.equals("file") && u.getPath() != null
            && u.getPath().startsWith("/android_asset/"));
      }

      // Sub-resource failures are expected noise in a file:// WebView (the PWA
      // tries to register a service worker and to fetch a manifest — both fail
      // harmlessly), so those stay silent. A *main-frame* failure is never
      // noise: it means the bundle is wrong. Show the offending URL and reason
      // instead of leaving Android's blank "can't load" page on screen with no
      // way to tell what went missing.
      @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
        if (req == null || !req.isForMainFrame()) return;
        String msg = "Load failed: " + req.getUrl() + " — " + err.getDescription();
        Log.e(TAG, msg);
        Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
      }

      // One-shot boot stamp: proof of *which* build is actually running on the
      // phone, which matters because debug APK artifacts are otherwise
      // indistinguishable from one another.
      @Override public void onPageFinished(WebView v, String url) {
        if (bootStamped) return;
        bootStamped = true;
        String stamp = "Evalue " + versionName() + " · " + entryPath;
        Log.i(TAG, "booted " + url + " (" + stamp + ")");
        // Debug builds only: a release APK should not greet the user with a
        // toast, but while debugging "is this even the build I just built?" is
        // the first question that needs answering.
        if (isDebuggable()) Toast.makeText(MainActivity.this, stamp, Toast.LENGTH_LONG).show();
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

    web.loadUrl("file:///android_asset/" + entryPath);
  }

  /**
   * Find the bundled entry page by probing the asset tree, so a mismatch
   * between the Gradle asset mapping and this class degrades into "still
   * works" rather than "blank screen".
   */
  private String resolveEntryPath() {
    logAssetTree();
    for (String candidate : new String[]{ "index.html", "evalue/index.html", "www/index.html" }) {
      if (assetExists(candidate)) {
        Log.i(TAG, "asset entry = " + candidate);
        return candidate;
      }
    }
    // No known layout matched — search one level down for any index.html.
    try {
      for (String dir : getAssets().list("")) {
        for (String file : getAssets().list(dir)) {
          if ("index.html".equals(file)) {
            String found = dir + "/index.html";
            Log.w(TAG, "asset entry = " + found + " (found by search)");
            return found;
          }
        }
      }
    } catch (IOException e) {
      Log.e(TAG, "could not list assets", e);
    }
    Log.e(TAG, "no index.html found anywhere under assets/");
    return "index.html";
  }

  private boolean assetExists(String path) {
    try {
      getAssets().open(path).close();
      return true;
    } catch (IOException e) {
      return false;
    }
  }

  /** Log the asset root so the logcat / boot toast explains any mismatch. */
  private void logAssetTree() {
    try {
      String[] root = getAssets().list("");
      Log.i(TAG, "asset root: " + java.util.Arrays.toString(root));
    } catch (IOException e) {
      Log.e(TAG, "could not list asset root", e);
    }
  }

  private boolean isDebuggable() {
    return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
  }

  private String versionName() {
    try {
      android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
      long code = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
      return pi.versionName + " (" + code + ")";
    } catch (Exception e) {
      return "unknown";
    }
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
