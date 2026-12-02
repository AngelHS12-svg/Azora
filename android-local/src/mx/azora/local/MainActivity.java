package mx.azora.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.*;
import java.io.OutputStream;

/** Native shell: app-private SQLite, loopback HTTP and Android's document picker. */
public final class MainActivity extends Activity {
    private WebView web;
    private LocalServer server;
    private BiometricAccess biometrics;
    private boolean relockOnReturn;
    private boolean userLeaving;
    private ValueCallback<Uri[]> chooser;
    private LocalServer.Export pendingExport;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // Avoid clinical information appearing in screenshots and recent-app previews.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setStatusBarColor(0xfff6f3ec);
        getWindow().setNavigationBarColor(0xfff6f3ec);
        try {
            biometrics = new BiometricAccess(this);
            server = new LocalServer(this, item -> runOnUiThread(() -> saveDocument(item)), biometrics);
            server.start();
            web = new WebView(this);
            WebView.setWebContentsDebuggingEnabled(false);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            // SAF grants access only to the file the user chooses. Navigation and
            // subresources using content:// remain blocked by the client and CSP.
            settings.setAllowContentAccess(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setSupportMultipleWindows(false);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if (server.isOwnOrigin(uri)) return false;
                    if (request.isForMainFrame() && "https".equals(uri.getScheme())) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                    }
                    return true;
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (server.isOwnOrigin(request.getUrl())) return null;
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0]));
                }
                @Override public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) { handler.cancel(); }
            });
            web.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (chooser != null) chooser.onReceiveValue(null);
                    chooser = callback;
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
                    try { startActivityForResult(intent, 101); } catch (Exception e) { chooser.onReceiveValue(null); chooser = null; }
                    return true;
                }
            });
            setContentView(web);
            web.loadUrl(server.origin() + "/#acceso", server.entryHeaders());
        } catch (Exception e) {
            new AlertDialog.Builder(this).setTitle("Azora no pudo abrirse").setMessage("No se borraron tus datos. Cierra la aplicación y vuelve a abrirla.").setPositiveButton("Cerrar", (d,w) -> finish()).show();
        }
    }
    private void saveDocument(LocalServer.Export item) {
        if (isFinishing() || pendingExport != null) { item.finish("cancelled"); return; }
        pendingExport = item;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(item.mime);
        intent.putExtra(Intent.EXTRA_TITLE, item.name);
        try { startActivityForResult(intent, 102); } catch (Exception e) { item.finish("failed"); pendingExport = null; }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 101 && chooser != null) {
            chooser.onReceiveValue(result == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null); chooser = null;
        }
        if (request == 102 && pendingExport != null) {
            final LocalServer.Export item = pendingExport; pendingExport = null;
            if (result != RESULT_OK || data == null || data.getData() == null) { item.finish("cancelled"); return; }
            if (!item.status.equals("pending")) return;
            final Uri destination = data.getData();
            new Thread(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(destination, "wt")) {
                    if (stream == null) throw new java.io.IOException();
                    stream.write(item.bytes); stream.flush(); item.finish("saved");
                } catch (Exception e) { item.finish("failed"); }
            }, "azora-export").start();
        }
    }
    @Override public void onBackPressed() {
        if (web != null) web.evaluateJavascript("document.querySelector('dialog[open]') ? document.querySelector('dialog[open]').dispatchEvent(new Event('cancel', {cancelable:true})) : history.back()", null);
        else super.onBackPressed();
    }
    @Override protected void onStop() {
        android.app.KeyguardManager keyguard=getSystemService(android.app.KeyguardManager.class);
        boolean screenLocked=keyguard!=null && keyguard.isKeyguardLocked();
        boolean ownPrompt=biometrics!=null && biometrics.pending() && !userLeaving && !screenLocked;
        if (web != null && biometrics != null && !ownPrompt && (biometrics.hasEnrollments() || biometrics.pending()) && chooser == null && pendingExport == null) {
            relockOnReturn = true;
            biometrics.cancelPending();
            // Clear the volatile key now and rebuild the locked UI on return.
            web.evaluateJavascript("window.dispatchEvent(new Event('azora-background'))", null);
        }
        super.onStop();
    }
    @Override protected void onStart() {
        super.onStart();
        if (relockOnReturn && web != null && server != null) { relockOnReturn=false; web.loadUrl(server.origin()+"/#acceso",server.entryHeaders()); }
    }
    @Override protected void onResume() { super.onResume(); userLeaving=false; if(biometrics!=null) biometrics.hostResumed(true); }
    @Override protected void onPause() { if(biometrics!=null) biometrics.hostResumed(false); super.onPause(); }
    @Override protected void onUserLeaveHint() { userLeaving=true; super.onUserLeaveHint(); }
    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        if (pendingExport != null) pendingExport.finish("cancelled");
        if (web != null) { web.stopLoading(); web.destroy(); }
        if (server != null) server.close();
        if (biometrics != null) biometrics.close();
        super.onDestroy();
    }
}
