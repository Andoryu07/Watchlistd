package io.github.andoryu07.moviestv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Every few hours, also while the app is closed: are planned movies on the
 * programme of your cinemas by now? The first time one is, you get a
 * notification. The programmes are the files js/cinema.js reads too; their
 * `k` lists the film's titles in the plain form that `names` have here.
 */
public class CinemaWatchJob extends JobService {

    private static final String TAG = "CinemaWatch";
    private static final String BASE = "https://raw.githubusercontent.com/Andoryu07/Watchlistd/cinema/c/";
    private static final String CHANNEL = "cinema";
    private static final int JOB = 7001;
    private static final long EVERY_MS = 4 * 3600_000L;
    /** A film of the same title from another time isn't the one you planned. */
    private static final int MAX_DAYS_APART = 400;

    private volatile Thread worker;

    // ---------- What to look for ----------

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("cinema", MODE_PRIVATE);
    }

    static synchronized void watch(Context context, JSONObject watch) {
        prefs(context).edit().putString("watch", watch.toString()).apply();
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        JSONArray movies = watch.optJSONArray("movies");
        if (movies == null || movies.length() == 0) {
            jobs.cancel(JOB);
        } else if (jobs.getPendingJob(JOB) == null) { // scheduling it again would start the wait over
            jobs.schedule(new JobInfo.Builder(JOB, new ComponentName(context, CinemaWatchJob.class))
                .setPeriodic(EVERY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build());
        }
    }

    /** What was found since the last call, as a JSON array. */
    static synchronized String take(Context context) {
        String found = prefs(context).getString("found", "[]");
        prefs(context).edit().remove("found").apply();
        return found;
    }

    /** Remember a find and stop looking for that movie. False if the app dropped the movie meanwhile. */
    private static synchronized boolean found(Context context, String id, String text) throws JSONException {
        SharedPreferences prefs = prefs(context);
        JSONObject watch = new JSONObject(prefs.getString("watch", "{}"));
        JSONArray movies = watch.optJSONArray("movies");
        JSONArray left = new JSONArray();
        boolean wanted = false;
        for (int i = 0; movies != null && i < movies.length(); i++) {
            if (id.equals(movies.getJSONObject(i).getString("id"))) wanted = true;
            else left.put(movies.get(i));
        }
        if (!wanted) return false;
        watch.put("movies", left);
        JSONArray found = new JSONArray(prefs.getString("found", "[]"));
        found.put(new JSONObject().put("id", id).put("at", java.time.Instant.now().toString()).put("text", text));
        prefs.edit().putString("watch", watch.toString()).putString("found", found.toString()).apply();
        return true;
    }

    // ---------- The job ----------

    @Override
    public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            boolean retry = false;
            try {
                check();
            } catch (IOException e) {
                Log.w(TAG, "Showtimes unavailable", e);
                retry = true;
            } catch (JSONException | RuntimeException e) {
                Log.w(TAG, "Check failed", e);
            }
            jobFinished(params, retry);
        });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        return false; // the next round is soon enough
    }

    private void check() throws IOException, JSONException {
        JSONObject watch = new JSONObject(prefs(this).getString("watch", "{}"));
        JSONArray movies = watch.optJSONArray("movies");
        JSONArray cinemas = watch.optJSONArray("cinemas");
        if (movies == null || movies.length() == 0 || cinemas == null) return;
        String now = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm", Locale.ROOT));

        // Per movie: the first showing at each cinema that has it
        List<List<String[]>> showings = new ArrayList<>();
        for (int i = 0; i < movies.length(); i++) showings.add(new ArrayList<>());
        IOException failed = null;
        for (int c = 0; c < cinemas.length(); c++) {
            JSONObject cinema = cinemas.getJSONObject(c);
            JSONArray films;
            try {
                films = new JSONObject(get(BASE + Uri.encode(cinema.getString("id")) + ".json")).getJSONArray("films");
            } catch (IOException e) {
                failed = e;
                continue;
            }
            for (int i = 0; i < movies.length(); i++) {
                String first = firstShowing(films, movies.getJSONObject(i), now);
                if (first != null) showings.get(i).add(new String[] { first, cinema.getString("name") });
            }
        }
        for (int i = 0; i < movies.length(); i++) {
            if (showings.get(i).isEmpty()) continue;
            JSONObject movie = movies.getJSONObject(i);
            String text = describe(showings.get(i));
            if (found(this, movie.getString("id"), text)) show(movie.getString("id"), movie.getString("title"), text);
        }
        if (failed != null) throw failed;
    }

    /** "2026-12-17T18:00", or null if it isn't on. */
    private static String firstShowing(JSONArray films, JSONObject movie, String now) throws JSONException {
        Set<String> names = new HashSet<>();
        JSONArray list = movie.getJSONArray("names");
        for (int i = 0; i < list.length(); i++) names.add(list.getString(i));
        String first = null;
        for (int f = 0; f < films.length(); f++) {
            JSONObject film = films.getJSONObject(f);
            JSONArray titles = film.optJSONArray("k");
            boolean same = false;
            for (int i = 0; titles != null && i < titles.length(); i++) same |= names.contains(titles.getString(i));
            if (!same || farApart(film.optString("d"), movie.optString("date"))) continue;
            JSONArray times = film.getJSONArray("s");
            for (int i = 0; i < times.length(); i++) {
                String at = times.getJSONArray(i).getString(0);
                if (at.compareTo(now) > 0 && (first == null || at.compareTo(first) < 0)) first = at;
            }
        }
        return first;
    }

    private static boolean farApart(String a, String b) {
        if (a.isEmpty() || b.isEmpty()) return false;
        try {
            return Math.abs(ChronoUnit.DAYS.between(LocalDate.parse(a), LocalDate.parse(b))) > MAX_DAYS_APART;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static String describe(List<String[]> showings) {
        String[] first = showings.get(0);
        for (String[] s : showings) if (s[0].compareTo(first[0]) < 0) first = s;
        int more = showings.size() - 1;
        String when = LocalDateTime.parse(first[0]).format(DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", Locale.getDefault()));
        return "Showtimes are out at " + first[1] + (more == 0 ? "" : more == 1 ? " and 1 more cinema" : " and " + more + " more cinemas") + ". First one: " + when;
    }

    private static String get(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(20_000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Status " + connection.getResponseCode());
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[16 * 1024];
                int n;
                while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }

    /** Tapping it opens the planner with this movie in front. */
    private void show(String id, String title, String text) {
        NotificationManager notifications = getSystemService(NotificationManager.class);
        if (!notifications.areNotificationsEnabled()) return; // it's in the app's inbox either way
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Cinema showtimes", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Movies on your planner that got showtimes at your cinemas");
        notifications.createNotificationChannel(channel);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("watchlistd://open/planner/" + Uri.encode(id)), this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int number = id.hashCode();
        notifications.notify(CHANNEL, number, new Notification.Builder(this, CHANNEL)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.drawable.notif_logo))
            .setColor(0xFF7A9A00)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, number, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build());
    }
}
