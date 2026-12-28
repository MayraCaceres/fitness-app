package com.fitness.entrenador;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.IOException;
import java.util.Locale;

/**
 * Muestra la app publicada en Vercel dentro de una app de Android.
 * Con internet carga la última versión publicada; sin internet (o si el sitio falla)
 * usa la copia incluida en el APK. Las dos comparten dirección, así que comparten datos.
 */
public class MainActivity extends Activity {
    static final String TAG = "FITNESS";
    static final String HOST = "fitness-app-omega-silk.vercel.app";
    static final String INICIO = "https://" + HOST + "/";

    /** Tiempo en segundo plano a partir del cual se vuelve a cargar la web. */
    private static final long REVISAR_MS = 10 * 60 * 1000;

    private static final int PEDIR_CAMARA_WEB = 1;
    private static final int PEDIR_CAMARA_FOTO = 2;
    private static final int ELEGIR_ARCHIVO = 3;

    /** WebView no trae síntesis de voz: la conectamos con la voz del teléfono. */
    private static final String VOZ_JS =
        "(function(){if(window.__voz)return;window.__voz=1;"
        + "var d=function(k,v){Object.defineProperty(window,k,{value:v,configurable:true,writable:true})};"
        + "d('SpeechSynthesisUtterance',function(t){this.text=t;this.rate=1});"
        + "d('speechSynthesis',{speak:function(u){AndroidVoz.hablar(String(u.text),+u.rate||1)},"
        + "cancel:function(){AndroidVoz.callar()},getVoices:function(){return[]}});})()";

    /** Atrás: cierra la subpantalla, luego vuelve a la primera pestaña y, si ya está ahí, sale. */
    private static final String ATRAS_JS =
        "(function(){var b=document.querySelector('#main [data-act=subBack]');if(b){b.click();return 1}"
        + "var n=document.querySelectorAll('#nav button');"
        + "if(n.length&&getComputedStyle(document.getElementById('nav')).display!=='none'"
        + "&&!n[0].classList.contains('on')){n[0].click();return 1}return 0})()";

    private WebView web;
    private volatile boolean usarCopia;
    private long salida;
    private PermissionRequest permisoWeb;
    private ValueCallback<Uri[]> archivo;
    private Uri foto;
    private TextToSpeech voz;
    private volatile boolean vozLista;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);

        web.addJavascriptInterface(new Voz(), "AndroidVoz");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Cromo());

        voz = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override public void onInit(int r) {
                if (r != TextToSpeech.SUCCESS || voz == null) return;
                int ok = voz.setLanguage(new Locale("es", "MX"));
                if (ok < 0) ok = voz.setLanguage(new Locale("es"));
                vozLista = ok >= 0;
            }
        });

        cargar();
    }

    /** Pide la última versión publicada. Los datos y la pestaña abierta se conservan en el teléfono. */
    private void cargar() {
        usarCopia = !hayInternet();
        web.loadUrl(INICIO);
    }

    private boolean hayInternet() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        Network n = cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private static boolean esNuestra(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost());
    }

    private static String tipo(String ruta) {
        if (ruta.endsWith(".html")) return "text/html";
        if (ruta.endsWith(".js")) return "text/javascript";
        if (ruta.endsWith(".webp")) return "image/webp";
        return "application/octet-stream";
    }

    private void cargarCopia() {
        if (usarCopia) return;
        usarCopia = true;
        web.post(new Runnable() {
            @Override public void run() { if (web != null) web.loadUrl(INICIO); }
        });
    }

    private boolean tieneCamara() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private class Cliente extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!usarCopia || !esNuestra(u) || !"GET".equals(r.getMethod())) return null;
            String p = u.getPath();
            if (p == null || p.isEmpty() || p.equals("/")) p = "/index.html";
            try {
                return new WebResourceResponse(tipo(p), "utf-8", getAssets().open("www" + p));
            } catch (IOException e) {
                return null;
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (!r.isForMainFrame() || esNuestra(r.getUrl())) return false;
            // Si el sitio publicado manda a otra dirección (por ejemplo, al ingreso de Vercel), usamos la copia.
            if (r.isRedirect() && !r.hasGesture()) { cargarCopia(); return true; }
            // Videollamadas y demás enlaces se abren en su propia app o en el navegador.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException e) {
                Toast.makeText(MainActivity.this, "No hay una app para abrir ese enlace", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icono) {
            v.evaluateJavascript(VOZ_JS, null);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            v.evaluateJavascript(VOZ_JS, null);
            v.evaluateJavascript("!!(document.getElementById('main')&&document.getElementById('main').children.length)",
                new ValueCallback<String>() {
                    @Override public void onReceiveValue(String ok) {
                        Log.i(TAG, "pantalla=" + ok + " copia=" + usarCopia);
                    }
                });
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) cargarCopia();
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
            if (r.isForMainFrame()) cargarCopia();
        }
    }

    private class Cromo extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest p) {
            boolean video = false;
            for (String x : p.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) video = true;
            }
            if (!video || !esNuestra(p.getOrigin())) { p.deny(); return; }
            if (tieneCamara()) { darCamara(p); return; }
            if (permisoWeb != null) permisoWeb.deny();
            permisoWeb = p;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, PEDIR_CAMARA_WEB);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest p) {
            if (p == permisoWeb) permisoWeb = null;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams f) {
            if (archivo != null) archivo.onReceiveValue(null);
            archivo = cb;
            // "Tomar foto" abre la cámara; el resto abre la galería.
            if (f.isCaptureEnabled() && Build.VERSION.SDK_INT >= 29) {
                if (tieneCamara()) abrirCamara();
                else requestPermissions(new String[]{Manifest.permission.CAMERA}, PEDIR_CAMARA_FOTO);
            } else {
                abrirGaleria();
            }
            return true;
        }
    }

    private void darCamara(PermissionRequest p) {
        p.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        // Durante el entrenamiento con cámara la pantalla no debe apagarse.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void abrirCamara() {
        try {
            ContentValues c = new ContentValues();
            c.put(MediaStore.Images.Media.DISPLAY_NAME, "fitness_" + System.currentTimeMillis() + ".jpg");
            c.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            foto = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c);
            if (foto == null) { abrirGaleria(); return; }
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, foto);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i, ELEGIR_ARCHIVO);
        } catch (RuntimeException e) {
            borrarFoto();
            abrirGaleria();
        }
    }

    private void abrirGaleria() {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
        try {
            startActivityForResult(i, ELEGIR_ARCHIVO);
        } catch (ActivityNotFoundException e) {
            entregar(null);
        }
    }

    private void borrarFoto() {
        if (foto != null) getContentResolver().delete(foto, null, null);
        foto = null;
    }

    private void entregar(Uri u) {
        if (archivo != null) archivo.onReceiveValue(u == null ? null : new Uri[]{u});
        archivo = null;
    }

    @Override
    protected void onActivityResult(int cod, int res, Intent d) {
        if (cod != ELEGIR_ARCHIVO) return;
        if (res != RESULT_OK) { borrarFoto(); entregar(null); return; }
        entregar(foto != null ? foto : d == null ? null : d.getData());
        foto = null;
    }

    @Override
    public void onRequestPermissionsResult(int cod, String[] ps, int[] rs) {
        boolean ok = tieneCamara();
        if (cod == PEDIR_CAMARA_WEB && permisoWeb != null) {
            if (ok) darCamara(permisoWeb); else permisoWeb.deny();
            permisoWeb = null;
        } else if (cod == PEDIR_CAMARA_FOTO) {
            if (ok) abrirCamara(); else abrirGaleria();
        }
    }

    private class Voz {
        @JavascriptInterface
        public void hablar(String t, float velocidad) {
            if (!vozLista) return;
            voz.setSpeechRate(velocidad);
            voz.speak(t, TextToSpeech.QUEUE_FLUSH, null, "fitness");
        }

        @JavascriptInterface
        public void callar() {
            if (vozLista) voz.stop();
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(ATRAS_JS, new ValueCallback<String>() {
            @Override public void onReceiveValue(String r) {
                if (!"1".equals(r)) finish();
            }
        });
    }

    @Override
    protected void onPause() {
        if (vozLista) voz.stop();
        web.onPause();
        salida = SystemClock.elapsedRealtime();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        // Si pasó un rato en segundo plano, busca cambios publicados.
        if (salida > 0 && archivo == null && SystemClock.elapsedRealtime() - salida > REVISAR_MS) cargar();
    }

    @Override
    protected void onDestroy() {
        vozLista = false;
        voz.shutdown();
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
