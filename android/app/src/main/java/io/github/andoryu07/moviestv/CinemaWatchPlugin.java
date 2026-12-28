package io.github.andoryu07.moviestv;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * Tells the background check (CinemaWatchJob) which planned movies to look
 * for and at which cinemas, and hands over what it found while the app was
 * closed. js/cinemawatch.js is the other side.
 */
@CapacitorPlugin(name = "CinemaWatch")
public class CinemaWatchPlugin extends Plugin {

    /** { cinemas: [{ id, name }], movies: [{ id, title, names, date }] }; no movies turns the check off. */
    @PluginMethod
    public void watch(PluginCall call) {
        JSObject watch = new JSObject();
        watch.put("cinemas", call.getArray("cinemas", new JSArray()));
        watch.put("movies", call.getArray("movies", new JSArray()));
        CinemaWatchJob.watch(getContext(), watch);
        call.resolve();
    }

    /** What was found since the last time: { found: [{ id, at, text }] }. */
    @PluginMethod
    public void take(PluginCall call) {
        try {
            JSObject out = new JSObject();
            out.put("found", new JSArray(CinemaWatchJob.take(getContext())));
            call.resolve(out);
        } catch (JSONException e) {
            call.reject(e.getMessage(), e);
        }
    }
}
