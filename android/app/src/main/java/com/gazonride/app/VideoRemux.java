package com.gazonride.app;

import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * The WebView's MediaRecorder writes a *fragmented* MP4: the header only
 * describes the first fragment, so the gallery thumbnail said 0:05 and
 * Instagram played 5 seconds of a 1:29 story. This copies the samples into
 * a regular MP4 (same encoded video, no re-encoding, full duration in the
 * header). On any problem the original file is kept.
 */
final class VideoRemux {
    private static final Map<String, Long> done = new HashMap<>();

    private VideoRemux() {}

    static synchronized void fix(File in) {
        if (in == null || !in.isFile() || !in.getName().toLowerCase().endsWith(".mp4")) return;
        Long len = done.get(in.getPath());
        if (len != null && len == in.length()) return;      // already a regular MP4
        File out = new File(in.getPath() + ".remux");
        MediaExtractor ex = new MediaExtractor();
        MediaMuxer mux = null;
        boolean ok = false;
        try {
            ex.setDataSource(in.getPath());
            int n = ex.getTrackCount();
            int[] map = new int[n];
            int maxSize = 2 * 1024 * 1024;
            mux = new MediaMuxer(out.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            int tracks = 0;
            for (int i = 0; i < n; i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                map[i] = -1;
                if (mime != null && (mime.startsWith("video/") || mime.startsWith("audio/"))) {
                    ex.selectTrack(i);
                    map[i] = mux.addTrack(f);
                    tracks++;
                    if (f.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE))
                        maxSize = Math.max(maxSize, f.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE));
                }
            }
            if (tracks == 0) return;
            mux.start();
            ByteBuffer buf = ByteBuffer.allocate(maxSize);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            long first = -1;
            int samples = 0;
            while (true) {
                int size = ex.readSampleData(buf, 0);
                if (size < 0) break;
                int t = ex.getSampleTrackIndex();
                long pts = ex.getSampleTime();
                if (first < 0) first = pts;
                if (t >= 0 && t < n && map[t] >= 0) {
                    info.offset = 0;
                    info.size = size;
                    info.presentationTimeUs = Math.max(0, pts - first);
                    info.flags = (ex.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0
                            ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                    mux.writeSampleData(map[t], buf, info);
                    samples++;
                }
                ex.advance();
            }
            mux.stop();
            ok = samples > 0;
        } catch (Exception e) {
            android.util.Log.w("GazOnRide", "MP4 remux failed, keeping the original", e);
        } finally {
            try { if (mux != null) mux.release(); } catch (Exception ignored) {}
            try { ex.release(); } catch (Exception ignored) {}
        }
        if (ok && out.length() > 0 && in.delete() && out.renameTo(in)) {
            done.put(in.getPath(), in.length());
        } else {
            out.delete();
        }
    }
}
