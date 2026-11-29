package com.gazonride.app;

/** Latest group-ride positions from the web page (gazon-group.js via
 *  AndroidBridge.groupRiders), read by the native navigation screen. */
final class GroupRiders {
    static volatile String json = "[]";
    static volatile long at = 0;
    private GroupRiders() {}
}
