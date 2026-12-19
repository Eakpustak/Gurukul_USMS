package com.eakpustak.gurukul;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.GeneralSecurityException;

/**
 * What a browser does for the website and a phone has to do itself (ADR-030): secure storage,
 * saving, opening and printing. The web side is apps/web/src/app/native/phone.ts.
 */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    private static final String DOCUMENTS = "documents";
    private SecureStore store;

    @Override
    public void load() {
        store = new SecureStore(getContext());
        deleteFiles();
    }

    /** Signed out: the next person with this phone finds no documents, photos or kept answers. */
    @PluginMethod
    public void forget(PluginCall call) {
        deleteFiles();
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().clearCache(true);
            call.resolve();
        });
    }

    /** Documents that were opened, and photos taken to hand in (Capacitor leaves those behind). */
    private void deleteFiles() {
        empty(folder());
        empty(getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES));
    }

    static void empty(File dir) {
        File[] files = dir == null ? null : dir.listFiles();
        if (files != null) for (File f : files) f.delete();
    }

    /* ------------------------------------------------------------- secure storage */

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (key == null) {
            call.reject("key");
            return;
        }
        JSObject out = new JSObject();
        String value = store.get(key);
        if (value != null) out.put("value", value);
        call.resolve(out);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (key == null || value == null) {
            call.reject("key and value");
            return;
        }
        try {
            store.set(key, value);
            call.resolve();
        } catch (GeneralSecurityException | IOException e) {
            // The cause stays out: it could name what was being saved.
            call.reject("This phone's secure storage isn't working.");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (key != null) store.remove(key);
        call.resolve();
    }

    /* ------------------------------------------------------------------ documents */

    /** Puts a file where `open` and `save` can reach it. Small steps keep big files out of Intents. */
    @PluginMethod
    public void stage(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("data");
            return;
        }
        try (OutputStream out = new FileOutputStream(file(call))) {
            out.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            call.reject("The file couldn't be kept on this phone.");
        }
    }

    /** Shows a staged file in the person's own viewer. `opened` is false when there is none. */
    @PluginMethod
    public void open(PluginCall call) {
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file(call));
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, call.getString("mime", "application/octet-stream"))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        JSObject out = new JSObject();
        try {
            getActivity().startActivity(view);
            out.put("opened", true);
        } catch (ActivityNotFoundException e) {
            out.put("opened", false);
        }
        call.resolve(out);
    }

    /** Asks where to save a staged file. Needs no storage permission on any Android version. */
    @PluginMethod
    public void save(PluginCall call) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mime", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, file(call).getName());
        try {
            startActivityForResult(call, create, "placeChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no place to save files.");
        }
    }

    @ActivityCallback
    private void placeChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSObject out = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            out.put("saved", false);
            call.resolve(out);
            return;
        }
        try (
            InputStream in = new FileInputStream(file(call));
            OutputStream to = getContext().getContentResolver().openOutputStream(data.getData())
        ) {
            if (to == null) throw new IOException();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) > 0; ) to.write(buffer, 0, n);
            out.put("saved", true);
            call.resolve(out);
        } catch (IOException | SecurityException e) {
            call.reject("The file couldn't be saved there.");
        }
    }

    /** The page on screen, with its print styles, through Android's print window (also "Save as PDF"). */
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Gurukul");
        getActivity().runOnUiThread(() -> {
            PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (printer == null) {
                call.reject("This phone can't print.");
                return;
            }
            printer.print(
                name,
                getBridge().getWebView().createPrintDocumentAdapter(name),
                new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
            );
            call.resolve();
        });
    }

    /** Whether this build carries Firebase's settings (docs/android-build.md). */
    @PluginMethod
    public void canPush(PluginCall call) {
        JSObject out = new JSObject();
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        out.put("ready", id != 0);
        call.resolve(out);
    }

    /* ----------------------------------------------------------------------- look */

    /** The strips behind the clock and the navigation bar follow the app's theme. */
    @PluginMethod
    public void bars(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", "#000000"));
        } catch (IllegalArgumentException e) {
            call.reject("color");
            return;
        }
        boolean dark = call.getBoolean("dark", true);
        getActivity().runOnUiThread(() -> {
            ((View) getBridge().getWebView().getParent()).setBackgroundColor(color);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(
                getActivity().getWindow(),
                getBridge().getWebView()
            );
            bars.setAppearanceLightStatusBars(!dark);
            bars.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }

    /* -------------------------------------------------------------------- helpers */

    private File folder() {
        File dir = new File(getContext().getCacheDir(), DOCUMENTS);
        dir.mkdirs();
        return dir;
    }

    /** Only a plain file name inside our own folder, whatever was asked for. */
    private File file(PluginCall call) {
        return new File(folder(), safeName(call.getString("name", "document")));
    }

    static String safeName(String name) {
        String safe = name.replaceAll("[^A-Za-z0-9._ -]+", "-").replaceAll("^[. ]+", "");
        if (safe.length() > 100) safe = safe.substring(safe.length() - 100);
        return safe.isEmpty() ? "document" : safe;
    }
}
