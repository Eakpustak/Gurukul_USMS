package com.eakpustak.gurukul;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.os.Environment;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Runs on a device or emulator: the real Keystore and the real WebView. */
@RunWith(AndroidJUnit4.class)
public class PhoneTest {

    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final SharedPreferences file = app.getSharedPreferences("gurukul.secure", Context.MODE_PRIVATE);

    @Test
    public void keepsSecretsSealed() throws Exception {
        SecureStore store = new SecureStore(app);
        store.set("test", "a-secret-token");
        assertEquals("a-secret-token", new SecureStore(app).get("test"));
        String first = file.getString("test", "");
        assertFalse(first.contains("a-secret-token"));
        store.set("test", "a-secret-token");
        assertFalse("the same secret must not look the same twice", first.equals(file.getString("test", "")));
        store.remove("test");
        assertNull(store.get("test"));
    }

    @Test
    public void refusesChangedOrMovedSecrets() throws Exception {
        SecureStore store = new SecureStore(app);
        store.set("one", "secret");
        // Copied under another name: sealed for "one" only.
        file.edit().putString("two", file.getString("one", "")).commit();
        assertNull(store.get("two"));
        file.edit().putString("one", "bm90IHNlYWxlZCBhdCBhbGwgYnkgdGhpcyBhcHA=").commit();
        assertNull(store.get("one"));
        assertFalse(file.contains("one"));
    }

    @Test
    public void fileNamesStayInTheirFolder() {
        assertFalse(PhonePlugin.safeName("../../databases/x").contains("/"));
        assertFalse(PhonePlugin.safeName("..\\x").startsWith("."));
        assertEquals("report-cards.pdf", PhonePlugin.safeName("report-cards.pdf"));
        assertEquals("document", PhonePlugin.safeName(".."));
    }

    @Test
    public void leavesNoFilesBehind() throws Exception {
        File photos = app.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File photo = new File(photos, "JPEG_test.jpg");
        assertTrue(photo.createNewFile());
        PhonePlugin.empty(photos);
        assertFalse(photo.exists());
    }

    @Test
    public void noOtherAppCanJoinItsTask() throws Exception {
        ActivityInfo main = app.getPackageManager().getActivityInfo(new ComponentName(app, MainActivity.class), 0);
        assertNull(main.taskAffinity);
    }

    @Test
    public void isNotBackedUp() {
        assertEquals(0, app.getApplicationInfo().flags & ApplicationInfo.FLAG_ALLOW_BACKUP);
    }

    /** The whole way: the app starts, its page runs, and the page reaches the Keystore. */
    @Test
    public void startsAndAsksForTheSchool() throws Exception {
        new SecureStore(app).remove("school");
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            String text = null;
            for (int i = 0; i < 120 && (text == null || !text.contains("School code")); i++) {
                Thread.sleep(500);
                text = evaluate(scenario, "document.body.innerText");
            }
            assertNotNull(text);
            assertTrue(text, text.contains("School code"));
            assertEquals("\"https://localhost\"", evaluate(scenario, "location.origin"));
            assertEquals("\"\"", evaluate(scenario, "document.cookie"));
        }
    }

    private static String evaluate(ActivityScenario<MainActivity> scenario, String js) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> out = new AtomicReference<>();
        scenario.onActivity(a ->
            a.getBridge().getWebView().evaluateJavascript(js, v -> {
                out.set(v);
                done.countDown();
            })
        );
        done.await(10, TimeUnit.SECONDS);
        return out.get();
    }
}
