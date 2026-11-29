package com.gazonride.app;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;

import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.model.BitmapDescriptor;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Group riders on the native navigation map: the same coloured dot with
 *  the rider's initial as in the app's own map. */
final class GroupMapLayer {
    private final GoogleMap map;
    private final float density;
    private final Map<String, Marker> markers = new HashMap<>();
    private final Map<String, String> looks = new HashMap<>();

    GroupMapLayer(GoogleMap map, float density) {
        this.map = map;
        this.density = density <= 0 ? 1f : density;
    }

    void update(String json) {
        Set<String> seen = new HashSet<>();
        try {
            JSONArray a = new JSONArray(json == null ? "[]" : json);
            for (int i = 0; i < a.length(); i++) {
                JSONObject r = a.optJSONObject(i);
                if (r == null) continue;
                String id = r.optString("id", "");
                double lat = r.optDouble("lat", Double.NaN), lon = r.optDouble("lon", Double.NaN);
                if (id.isEmpty() || Double.isNaN(lat) || Double.isNaN(lon)) continue;
                String name = r.optString("name", "Sürücü");
                String color = r.optString("color", "#1E88E5");
                boolean stale = r.optBoolean("stale", false);
                String initial = name.isEmpty() ? "?" : name.substring(0, 1).toUpperCase(new Locale("tr", "TR"));
                String look = color + "|" + initial + "|" + stale;
                LatLng pos = new LatLng(lat, lon);
                seen.add(id);
                Marker m = markers.get(id);
                if (m == null) {
                    m = map.addMarker(new MarkerOptions().position(pos).title(name)
                            .icon(icon(color, initial, stale)).anchor(0.5f, 0.5f).zIndex(5f));
                    if (m == null) continue;
                    markers.put(id, m);
                    looks.put(id, look);
                } else {
                    m.setPosition(pos);
                    m.setTitle(name);
                    if (!look.equals(looks.get(id))) { m.setIcon(icon(color, initial, stale)); looks.put(id, look); }
                }
            }
        } catch (Exception ignored) { }
        Iterator<Map.Entry<String, Marker>> it = markers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Marker> e = it.next();
            if (!seen.contains(e.getKey())) {
                try { e.getValue().remove(); } catch (Exception ignored) { }
                looks.remove(e.getKey());
                it.remove();
            }
        }
    }

    void clear() { update("[]"); }

    private BitmapDescriptor icon(String color, String initial, boolean stale) {
        int size = Math.round(28 * density), stroke = Math.round(3 * density);
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        int alpha = stale ? 120 : 255;
        p.setColor(Color.WHITE);
        p.setAlpha(alpha);
        c.drawCircle(size / 2f, size / 2f, size / 2f, p);
        int fill;
        try { fill = Color.parseColor(color); } catch (Exception e) { fill = Color.rgb(30, 136, 229); }
        p.setColor(fill);
        p.setAlpha(alpha);
        c.drawCircle(size / 2f, size / 2f, size / 2f - stroke, p);
        p.setColor(Color.WHITE);
        p.setAlpha(alpha);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setTextSize(13 * density);
        Paint.FontMetrics fm = p.getFontMetrics();
        c.drawText(initial, size / 2f, size / 2f - (fm.ascent + fm.descent) / 2f, p);
        return BitmapDescriptorFactory.fromBitmap(b);
    }
}
