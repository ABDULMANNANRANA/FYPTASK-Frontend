package com.todolistapp.location

import android.content.Context
import android.location.Location
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Shared state between BackgroundLocationModule (the React Native bridge) and
 * LocationTrackingService (the Android foreground service).
 *
 * Both read and write through this singleton, so the tracking flag and the
 * latest GPS fix survive activity restarts and app switches.
 */
object LocationTrackingState {

    /** Implemented by BackgroundLocationModule to forward events to JavaScript. */
    interface Listener {
        fun onLocationUpdate(params: WritableMap)
        fun onTrackingStarted()
        fun onTrackingStopped(reason: String)
    }

    private val listeners = CopyOnWriteArraySet<Listener>()

    // ------------------------------------------------------------- tracking flag

    /** True while LocationTrackingService is actively receiving GPS updates. */
    @Volatile
    var isTracking: Boolean = false

    /** True while the foreground service is alive. */
    @Volatile
    var isServiceRunning: Boolean = false

    // ------------------------------------------------------------- latest fix

    @Volatile
    var latestLocation: Location? = null

    /** System time (ms) at which latestLocation was captured. */
    @Volatile
    var latestLocationTime: Long = 0L

    fun updateLatestLocation(location: Location) {
        latestLocation = location
        latestLocationTime = System.currentTimeMillis()
    }

    fun clearLatestLocation() {
        latestLocation = null
        latestLocationTime = 0L
    }

    /** Latest fix and its capture time as (location, timestampMs). */
    fun snapshot(): Pair<Location?, Long> = Pair(latestLocation, latestLocationTime)

    /** Latest coordinates as (latitude, longitude); (0.0, 0.0) when no fix exists yet. */
    fun lastKnownCoords(): Pair<Double, Double> {
        val location = latestLocation ?: return Pair(0.0, 0.0)
        return Pair(location.latitude, location.longitude)
    }

    // ------------------------------------------------------------- configuration

    /**
     * Tracking configuration, persisted in SharedPreferences so the service can
     * restart (START_STICKY) with exactly the settings the JS layer chose.
     */
    data class TrackingConfig(
        val intervalMs: Long = 15000L,
        val distanceFilterMeters: Float = 25f,
        val userId: Int = 0,
        val token: String = "",
        val apiUrl: String = ""
    )

    private const val PREFS_NAME = "background_location_prefs"

    fun saveConfig(context: Context, config: TrackingConfig) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putLong("intervalMs", config.intervalMs)
            .putFloat("distanceFilterMeters", config.distanceFilterMeters)
            .putInt("userId", config.userId)
            .putString("token", config.token)
            .putString("apiUrl", config.apiUrl)
            .apply()
    }

    fun readConfig(context: Context): TrackingConfig {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return TrackingConfig(
            intervalMs = prefs.getLong("intervalMs", 15000L),
            distanceFilterMeters = prefs.getFloat("distanceFilterMeters", 25f),
            userId = prefs.getInt("userId", 0),
            token = prefs.getString("token", "") ?: "",
            apiUrl = prefs.getString("apiUrl", "") ?: ""
        )
    }

    /** (intervalMs, distanceFilterMeters) from the persisted config. */
    fun readIntervalAndDistance(context: Context): Pair<Long, Float> {
        val config = readConfig(context)
        return Pair(config.intervalMs, config.distanceFilterMeters)
    }

    // ------------------------------------------------------------- JS payloads

    fun locationToWritableMap(location: Location): WritableMap =
        Arguments.createMap().apply {
            putDouble("latitude", location.latitude)
            putDouble("longitude", location.longitude)
            putDouble("accuracy", location.accuracy.toDouble())
            putDouble("altitude", if (location.hasAltitude()) location.altitude else 0.0)
            putDouble("speed", if (location.hasSpeed()) location.speed.toDouble() else 0.0)
            putDouble("heading", if (location.hasBearing()) location.bearing.toDouble() else 0.0)
            putDouble("timestamp", location.time.toDouble())
            putDouble("capturedAt", latestLocationTime.toDouble())
        }

    // ------------------------------------------------------------- listeners / events

    fun addListener(listener: Listener) {
        listeners.add(listener)
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    fun emitLocationUpdate(location: Location) {
        val params = try {
            locationToWritableMap(location)
        } catch (_: Exception) {
            // React context not ready (e.g. service restarted before RN started).
            return
        }

        listeners.forEach { listener ->
            try {
                listener.onLocationUpdate(params)
            } catch (_: Exception) {
                // One broken listener must not stop the others.
            }
        }
    }

    fun emitTrackingStarted() {
        listeners.forEach { listener ->
            try {
                listener.onTrackingStarted()
            } catch (_: Exception) {
            }
        }
    }

    fun emitTrackingStopped(reason: String) {
        listeners.forEach { listener ->
            try {
                listener.onTrackingStopped(reason)
            } catch (_: Exception) {
            }
        }
    }
}