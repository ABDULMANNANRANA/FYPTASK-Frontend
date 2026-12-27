package com.todolistapp.location

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * React Native bridge for background location tracking.
 *
 * JS-visible methods (module name "BackgroundLocation"):
 *   startTracking(intervalMs, distanceFilterMeters, apiUrl, token, promise)
 *   stopTracking(promise)
 *   isTracking(promise)
 *   getLastKnownLocation(promise)
 *
 * JS events (via RCTDeviceEventEmitter):
 *   BackgroundLocationUpdate / BackgroundLocationStarted / BackgroundLocationStopped
 */
class BackgroundLocationModule(
    private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext), LocationTrackingState.Listener {

    companion object {
        const val NAME = "BackgroundLocation"
    }

    init {
        LocationTrackingState.addListener(this)
    }

    override fun getName(): String = NAME

    /** RN >= 0.74 teardown hook (replaces onCatalystInstanceDestroy). */
    override fun invalidate() {
        LocationTrackingState.removeListener(this)
        super.invalidate()
    }

    // ------------------------------------------------------------- JS API

    @ReactMethod
    fun startTracking(
        intervalMs: Double,
        distanceFilterMeters: Double,
        apiUrl: String,
        token: String,
        promise: Promise
    ) {
        if (!hasLocationPermission()) {
            promise.reject("PERMISSION_MISSING", "Location permission is not granted.")
            return
        }

        val serviceIntent = Intent(reactContext, LocationTrackingService::class.java).apply {
            action = LocationTrackingService.ACTION_START
            putExtra(LocationTrackingService.EXTRA_INTERVAL_MS, intervalMs.toLong())
            putExtra(LocationTrackingService.EXTRA_DISTANCE_FILTER, distanceFilterMeters.toFloat())
            putExtra(LocationTrackingService.EXTRA_API_URL, apiUrl)
            putExtra(LocationTrackingService.EXTRA_TOKEN, token)
        }

        try {
            ContextCompat.startForegroundService(reactContext, serviceIntent)
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("START_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun stopTracking(promise: Promise) {
        try {
            reactContext.startService(LocationTrackingService.stopIntent(reactContext))
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("STOP_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun isTracking(promise: Promise) {
        promise.resolve(LocationTrackingService.isRunning)
    }

    @ReactMethod
    fun getLastKnownLocation(promise: Promise) {
        val (location, _) = LocationTrackingState.snapshot()

        if (location == null) {
            promise.resolve(null)
        } else {
            promise.resolve(LocationTrackingState.locationToWritableMap(location))
        }
    }

    // ------------------------------------------------------ Listener impl

    override fun onLocationUpdate(params: WritableMap) {
        emitEvent("BackgroundLocationUpdate", params)
    }

    override fun onTrackingStarted() {
        emitEvent("BackgroundLocationStarted", Arguments.createMap())
    }

    override fun onTrackingStopped(reason: String) {
        val params = Arguments.createMap()
        params.putString("reason", reason)
        emitEvent("BackgroundLocationStopped", params)
    }

    // ------------------------------------------------------------- helpers

    private fun emitEvent(eventName: String, params: WritableMap) {
        try {
            reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        } catch (_: Exception) {
            // JS side not ready (e.g. event fired before React loaded) - drop it.
        }
    }

    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                reactContext, Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
}