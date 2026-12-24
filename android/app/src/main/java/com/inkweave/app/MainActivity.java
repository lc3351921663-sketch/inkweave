package com.inkweave.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.util.ArrayList;

/**
 * 墨织 InkWeave · Android 独立离线版
 *
 * 界面完全复用桌面端的 web/ 资源；Python 标准库后端以 Chaquopy 嵌入进程，
 * 只监听 127.0.0.1，数据落在应用私有目录 filesDir/data 内，不申请存储权限。
 */
public class MainActivity extends Activity {

    private static final int REQ_FILE = 1001;
    private static final int REQ_SAVE = 1002;
    private static final int REQ_MIC = 1003;
    private static final String LOCAL_HOST = "127.0.0.1";
    private static final int START_PORT = 8765;

    private WebView web;
    private FrameLayout root;
    private View splashLayer;
    private boolean pageReady = false;

    private ValueCallback<Uri[]> filePathCallback;

    private File pendingDownload;
    private String pendingDownloadName;
    private String pendingDownloadMime;

    private int port = START_PORT;
    private volatile boolean serverStarted = false;

    /* ---------------- 语音录入（听写） ---------------- */
    private SpeechRecognizer speechRecognizer;
    private boolean wantListen = false;
    private boolean micRequestPending = false;
    private long lastSpeechRestart = 0L;

    /* ---------------- 朗读（TTS） ---------------- */
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private int ttsSeq = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        startPythonServer();
    }

    private void buildUi() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0E0C0A"));
        window.setNavigationBarColor(Color.parseColor("#0E0C0A"));

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0E0C0A"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0E0C0A"));
        web.setVisibility(View.INVISIBLE);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        splashLayer = buildSplash();
        root.addView(splashLayer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        enterImmersive();
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                // 全屏后键盘不会自动顶起布局，这里手动让出输入法高度
                v.setPadding(0, 0, 0, insets.getInsets(WindowInsets.Type.ime()).bottom);
                return insets;
            });
        }
        configureWebView();
    }

    /** 平板/手机全屏沉浸：隐藏状态栏与任务栏，边缘轻扫可临时唤出。 */
    private void enterImmersive() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController c = window.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersive();
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // 自行处理旋转时 WebView 的 Surface 不会跟着改尺寸，强制重新测量一次
        if (web != null) {
            web.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.requestLayout();
            root.requestLayout();
            web.postDelayed(() -> {
                web.requestLayout();
                web.invalidate();
            }, 180);
        }
        enterImmersive();
    }

    private View buildSplash() {
        FrameLayout layer = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#161210"), Color.parseColor("#0A0908")});
        layer.setBackground(bg);

        TextView title = new TextView(this);
        title.setText("墨  织");
        title.setTextColor(Color.parseColor("#D8BE86"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 34);
        title.setLetterSpacing(0.28f);
        title.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.gravity = Gravity.CENTER;
        tp.bottomMargin = dp(56);
        layer.addView(title, tp);

        TextView sub = new TextView(this);
        sub.setText("INKWEAVE");
        sub.setTextColor(Color.parseColor("#6E6354"));
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        sub.setLetterSpacing(0.42f);
        sub.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sp.gravity = Gravity.CENTER;
        sp.topMargin = dp(16);
        layer.addView(sub, sp);

        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        bar.getIndeterminateDrawable().setTint(Color.parseColor("#C9A96A"));
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(dp(22), dp(22));
        bp.gravity = Gravity.CENTER;
        bp.topMargin = dp(96);
        layer.addView(bar, bp);

        return layer;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void configureWebView() {
        WebSettings s = web.getSettings();
        // 仅调试包开启远程检查，正式包保持关闭
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 26) {
            s.setSafeBrowsingEnabled(false);
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String host = uri.getHost() == null ? "" : uri.getHost();
                    if (LOCAL_HOST.equals(host)) {
                        return false;
                    }
                }
                // 外部链接交给系统浏览器，应用内只跑本地界面
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (pageReady) return;
                pageReady = true;
                web.setVisibility(View.VISIBLE);
                if (splashLayer != null) {
                    splashLayer.animate().alpha(0f).setDuration(320).withEndAction(() -> {
                        if (splashLayer != null) {
                            root.removeView(splashLayer);
                            splashLayer = null;
                        }
                    }).start();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this, "界面加载失败，请重新打开应用", Toast.LENGTH_LONG).show();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(intent, REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "没有可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                fetchAndSave(url, contentDisposition, mimeType);
            }
        });

        web.addJavascriptInterface(new SpeechBridge(), "InkWeaveSpeech");
        web.addJavascriptInterface(new TtsBridge(), "InkWeaveTts");
    }

    /* ================= 朗读：系统 TTS 桥 ================= */

    private class TtsBridge {
        @JavascriptInterface
        public void init() {
            runOnUiThread(() -> ensureTts());
        }

        @JavascriptInterface
        public boolean isReady() {
            return ttsReady;
        }

        @JavascriptInterface
        public void speak(String text, double rate) {
            if (text == null || text.trim().isEmpty()) return;
            runOnUiThread(() -> speakNow(text.trim(), rate));
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> stopTts());
        }
    }

    private void ensureTts() {
        if (tts != null) return;
        tts = new TextToSpeech(this, status -> {
            if (status != TextToSpeech.SUCCESS) {
                ttsReady = false;
                runJs("window.inkweaveTtsError && window.inkweaveTtsError('系统没有可用的语音合成引擎，去系统设置里安装「文字转语音」');");
                return;
            }
            tts.setLanguage(java.util.Locale.SIMPLIFIED_CHINESE);
            tts.setSpeechRate(1.0f);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    runJs("window.inkweaveTtsStart && window.inkweaveTtsStart();");
                }

                @Override
                public void onDone(String utteranceId) {
                    runJs("window.inkweaveTtsDone && window.inkweaveTtsDone();");
                }

                @Override
                public void onError(String utteranceId) {
                    runJs("window.inkweaveTtsDone && window.inkweaveTtsDone();");
                }
            });
            ttsReady = true;
        });
    }

    private void speakNow(String text, double rate) {
        ensureTts();
        if (tts == null) return;
        if (!ttsReady) {
            /* 引擎刚创建，等它 ready 再读，避免第一句丢失 */
            new Handler(Looper.getMainLooper()).postDelayed(() -> speakNow(text, rate), 220);
            return;
        }
        try {
            tts.setSpeechRate((float) Math.max(0.6d, Math.min(1.8d, rate <= 0 ? 1d : rate)));
            tts.setPitch(1.0f);
            ttsSeq += 1;
            tts.speak(text, TextToSpeech.QUEUE_FLUSH,
                    null, "inkweave-" + ttsSeq);
        } catch (Throwable e) {
            runJs("window.inkweaveTtsError && window.inkweaveTtsError('朗读出错：" + e.getMessage() + "');");
        }
    }

    private void stopTts() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {
            }
        }
        runJs("window.inkweaveTtsDone && window.inkweaveTtsDone();");
    }

    /* ================= 语音录入：系统语音识别桥 ================= */

    /** 暴露给前端的 window.InkWeaveSpeech */
    private class SpeechBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
        }

        @JavascriptInterface
        public void startListening() {
            runOnUiThread(() -> beginSpeech());
        }

        @JavascriptInterface
        public void stopListening() {
            runOnUiThread(() -> endSpeech(true));
        }
    }

    private void beginSpeech() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emitSpeechError("这台设备没有可用的系统语音识别，装一个语音服务（如 Google 语音服务）再试");
            return;
        }
        wantListen = true;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            if (!micRequestPending) {
                micRequestPending = true;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            }
            return;
        }
        startRecognizer();
    }

    private void startRecognizer() {
        if (web == null || !wantListen) return;
        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                }

                @Override
                public void onBeginningOfSpeech() {
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                }

                @Override
                public void onEndOfSpeech() {
                }

                @Override
                public void onError(int error) {
                    /* 静音、没听懂、刚结束都直接续听，不让用户察觉 */
                    boolean soft = error == SpeechRecognizer.ERROR_NO_MATCH
                            || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                            || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                            || error == SpeechRecognizer.ERROR_CLIENT;
                    if (soft && wantListen) {
                        restartRecognizerSoon();
                        return;
                    }
                    if (wantListen) {
                        emitSpeechError(speechErrorText(error));
                        endSpeech(true);
                    }
                }

                @Override
                public void onResults(Bundle results) {
                    ArrayList<String> list = results == null ? null
                            : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (list != null && !list.isEmpty()) {
                        emitSpeechResult(list.get(0));
                    }
                    if (wantListen) restartRecognizerSoon();
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> list = partialResults == null ? null
                            : partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (list != null && !list.isEmpty()) {
                        emitSpeechInterim(list.get(0));
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                }
            });
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        try {
            speechRecognizer.startListening(intent);
        } catch (Exception e) {
            emitSpeechError("启动语音识别失败：" + e.getMessage());
            endSpeech(true);
        }
    }

    private void restartRecognizerSoon() {
        long now = System.currentTimeMillis();
        if (now - lastSpeechRestart < 200) return;
        lastSpeechRestart = now;
        new Handler(Looper.getMainLooper()).postDelayed(this::startRecognizer, 160);
    }

    private void endSpeech(boolean notifyWeb) {
        wantListen = false;
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            } catch (Throwable ignored) {
            }
            speechRecognizer = null;
        }
        if (notifyWeb) runJs("window.inkweaveSpeechEnd && window.inkweaveSpeechEnd();");
    }

    private void emitSpeechResult(String text) {
        if (text == null) return;
        String clean = text.trim();
        if (clean.isEmpty()) return;
        runJs("window.inkweaveSpeechResult && window.inkweaveSpeechResult(" + jsQuote(clean) + ");");
    }

    private void emitSpeechInterim(String text) {
        if (text == null) return;
        String clean = text.trim();
        if (clean.isEmpty()) return;
        runJs("window.inkweaveSpeechInterim && window.inkweaveSpeechInterim(" + jsQuote(clean) + ");");
    }

    private void emitSpeechError(String message) {
        runJs("window.inkweaveSpeechError && window.inkweaveSpeechError("
                + jsQuote(message == null ? "语音识别失败" : message) + ");");
    }

    private void runJs(final String code) {
        final WebView view = web;
        if (view == null) return;
        view.post(() -> {
            try {
                view.evaluateJavascript(code, null);
            } catch (Throwable ignored) {
            }
        });
    }

    private static String jsQuote(String text) {
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    private static String speechErrorText(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "麦克风被占用或没有声音输入，检查一下录音权限";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "没有录音权限，请在系统设置里允许墨织使用麦克风";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "系统语音识别需要联网，目前连不上服务。可先在设置里下载离线语音包";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "没听清，再说一次";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "识别服务忙，稍等一下再试";
            case SpeechRecognizer.ERROR_SERVER:
                return "系统语音服务返回错误";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "没听到声音";
            default:
                return "语音识别出错（代码 " + error + "）";
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC) {
            micRequestPending = false;
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted && wantListen) {
                startRecognizer();
            } else {
                wantListen = false;
                emitSpeechError("没有录音权限，无法语音录入。请到系统设置里允许墨织使用麦克风");
            }
        }
    }

    private void startPythonServer() {
        new Thread(() -> {
            String error = null;
            try {
                if (!Python.isStarted()) {
                    Python.start(new AndroidPlatform(getApplicationContext()));
                }
                File dataDir = new File(getFilesDir(), "data");
                if (!dataDir.exists() && !dataDir.mkdirs()) {
                    throw new IllegalStateException("无法创建数据目录");
                }
                PyObject entry = Python.getInstance().getModule("android_entry");
                PyObject result = entry.callAttr("start", dataDir.getAbsolutePath(), START_PORT);
                port = result.toInt();
                serverStarted = true;
            } catch (Throwable t) {
                error = t.toString();
            }
            final String message = error;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || web == null) return;
                if (message != null) {
                    Toast.makeText(MainActivity.this, "启动失败：" + message, Toast.LENGTH_LONG).show();
                    return;
                }
                web.loadUrl("http://" + LOCAL_HOST + ":" + port + "/");
            });
        }, "inkweave-python").start();
    }

    private void fetchAndSave(String url, String contentDisposition, String mimeType) {
        Toast.makeText(this, "正在导出…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            File tmp = null;
            String name = "墨织导出.txt";
            try {
                String decoded = contentDisposition == null ? "" : contentDisposition;
                int idx = decoded.toLowerCase().indexOf("filename*=utf-8''");
                if (idx >= 0) {
                    name = URLDecoder.decode(decoded.substring(idx + 17).trim(), "UTF-8");
                } else {
                    int plain = decoded.toLowerCase().indexOf("filename=");
                    if (plain >= 0) {
                        name = decoded.substring(plain + 9).trim().replace("\"", "");
                    }
                }
                if (name.isEmpty()) {
                    String path = Uri.parse(url).getLastPathSegment();
                    if (path != null && !path.isEmpty()) name = path;
                }
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.connect();
                File dir = new File(getCacheDir(), "exports");
                if (!dir.exists()) dir.mkdirs();
                tmp = new File(dir, "export-" + System.currentTimeMillis());
                try (InputStream in = conn.getInputStream();
                     OutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                } finally {
                    conn.disconnect();
                }
                final File ready = tmp;
                final String fname = name;
                final String fmime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;
                runOnUiThread(() -> {
                    pendingDownload = ready;
                    pendingDownloadName = fname;
                    pendingDownloadMime = fmime;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(fmime);
                    intent.putExtra(Intent.EXTRA_TITLE, fname);
                    try {
                        startActivityForResult(intent, REQ_SAVE);
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "没有可用的保存位置", Toast.LENGTH_LONG).show();
                    }
                });
            } catch (Exception e) {
                final String msg = e.getMessage();
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "导出失败：" + msg, Toast.LENGTH_LONG).show());
            }
        }, "inkweave-export").start();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            if (filePathCallback != null) {
                Uri[] result = null;
                if (resultCode == RESULT_OK && data != null) {
                    result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                }
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        if (requestCode == REQ_SAVE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingDownload != null) {
                Uri target = data.getData();
                try (InputStream in = new java.io.FileInputStream(pendingDownload);
                     OutputStream out = getContentResolver().openOutputStream(target)) {
                    if (out != null) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                        }
                        out.flush();
                        Toast.makeText(this, "已保存到所选位置", Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(this, "保存失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
            if (pendingDownload != null) {
                pendingDownload.delete();
                pendingDownload = null;
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript(
                "(function(){try{if(window.inkweaveBack){return window.inkweaveBack()?'1':'0';}}catch(e){}return '0';})()",
                value -> {
                    if ("\"1\"".equals(value)) return;
                    if (web.canGoBack()) {
                        web.goBack();
                    } else {
                        finish();
                    }
                });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        endSpeech(false);
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Throwable ignored) {
            }
            tts = null;
            ttsReady = false;
        }
        if (serverStarted) {
            try {
                Python.getInstance().getModule("android_entry").callAttr("stop");
            } catch (Throwable ignored) {
            }
            serverStarted = false;
        }
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}

