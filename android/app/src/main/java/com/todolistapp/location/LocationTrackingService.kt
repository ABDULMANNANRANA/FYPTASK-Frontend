package com.todolistapp.location

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Foreground service that keeps receiving GPS fixes while the app is closed,
 * mirrors them into LocationTrackingState, and - when the JS layer supplied a
 * token/apiUrl - uploads throttled pings to the same endpoint the app uses
 * (POST {BASE_URL}/User/location with {latitude, longitude, accuracy}).
 */
class LocationTrackingService : Service(), LocationListener {

    companion object {
        private const val TAG = "LocationTrackingSvc"

        const val ACTION_START = "com.todolistapp.location.ACTION_START"
        const val ACTION_STOP = "com.todolistapp.location.ACTION_STOP"

        const val EXTRA_INTERVAL_MS = "intervalMs"
        const val EXTRA_DISTANCE_FILTER = "distanceFilter"
        const val EXTRA_USER_ID = "userId"
        const val EXTRA_TOKEN = "token"
        const val EXTRA_API_URL = "apiUrl"

        const val NOTIFICATION_ID = 4242
        const val CHANNEL_ID = "background_location_channel"

        // Defaults mirror src/services/location.js (WATCH_* constants).
        const val DEFAULT_INTERVAL_MS = 15000L
        const val DEFAULT_DISTANCE_FILTER_METERS = 25f

        // Upload throttle, mirroring location.js UPLOAD_* constants.
        private const val UPLOAD_MIN_INTERVAL_MS = 2L * 60 * 1000
        private const val UPLOAD_MIN_DISTANCE_METERS = 100.0

        @Volatile
        var isRunning: Boolean = false
            private set

        fun startIntent(
            context: Context,
            intervalMs: Long = DEFAULT_INTERVAL_MS,
            distanceFilterMeters: Float = DEFAULT_DISTANCE_FILTER_METERS
        ): Intent =
            Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_INTERVAL_MS, intervalMs)
                putExtra(EXTRA_DISTANCE_FILTER, distanceFilterMeters)
            }

        fun stopIntent(context: Context): Intent =
            Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_STOP
            }
    }

    private var intervalMs = DEFAULT_INTERVAL_MS
    private var distanceFilterMeters = DEFAULT_DISTANCE_FILTER_METERS
    private var uploadToken: String? = null
    private var uploadApiUrl: String? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private val uploadExecutor = Executors.newSingleThreadExecutor()

    private var lastUploadAt = 0L
    private var lastUploadedLatitude = Double.NaN
    private var lastUploadedLongitude = Double.NaN

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopTracking("user_stop")
                return START_NOT_STICKY
            }
            else -> {
                // ACTION_START (or a sticky restart with a null intent).
                readSettings(intent)
                startTracking()
            }
        }
        return START_STICKY
    }

    private fun readSettings(intent: Intent?) {
        val persisted = LocationTrackingState.readConfig(this)

        intervalMs = intent?.getLongExtra(EXTRA_INTERVAL_MS, persisted.intervalMs)
            ?: persisted.intervalMs
        distanceFilterMeters =
            intent?.getFloatExtra(EXTRA_DISTANCE_FILTER, persisted.distanceFilterMeters)
                ?: persisted.distanceFilterMeters
        uploadToken = intent?.getStringExtra(EXTRA_TOKEN)
            ?: persisted.token.takeIf { it.isNotEmpty() }
        uploadApiUrl = intent?.getStringExtra(EXTRA_API_URL)
            ?: persisted.apiUrl.takeIf { it.isNotEmpty() }

        LocationTrackingState.saveConfig(
            this,
            LocationTrackingState.TrackingConfig(
                intervalMs = intervalMs,
                distanceFilterMeters = distanceFilterMeters,
                userId = intent?.getIntExtra(EXTRA_USER_ID, persisted.userId)
                    ?: persisted.userId,
                token = uploadToken ?: "",
                apiUrl = uploadApiUrl ?: ""
            )
        )
    }

    private fun startTracking() {
        if (isRunning) {
            // Already running - just make sure the foreground notification is shown.
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, buildNotification(), foregroundType()
            )
            return
        }

        if (!hasLocationPermission()) {
            Log.w(TAG, "Location permission is missing - stopping tracking service.")
            stopSelf()
            return
        }

        val locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager

        try {
            locationManager.requestLocationUpdates(
                LocationManager.GPS_PROVIDER,
                intervalMs,
                distanceFilterMeters,
                this,
                mainHandler.looper
            )
        } catch (_: Exception) {
            // GPS provider can be unavailable on some devices.
        }

        try {
            locationManager.requestLocationUpdates(
                LocationManager.NETWORK_PROVIDER,
                intervalMs,
                distanceFilterMeters,
                this,
                mainHandler.looper
            )
        } catch (_: Exception) {
            // Network provider can also be unavailable.
        }

        ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), foregroundType())

        isRunning = true
        LocationTrackingState.isServiceRunning = true
        LocationTrackingState.isTracking = true
        LocationTrackingState.emitTrackingStarted()
    }

    private fun stopTracking(reason: String) {
        val locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        try {
            locationManager.removeUpdates(this)
        } catch (_: Exception) {
        }

        if (isRunning) {
            isRunning = false
            LocationTrackingState.isServiceRunning = false
            LocationTrackingState.isTracking = false
            LocationTrackingState.emitTrackingStopped(reason)
        }

        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

        override fun onLocationChanged(location: Location) {
        LocationTrackingState.updateLatestLocation(location)
        LocationTrackingState.emitLocationUpdate(location)
        uploadLocationThrottled(location)
    }

    /** Called on Android 14+ when the location foreground-service time budget runs out. */
    override fun onTimeout(startId: Int) {
        stopTracking("timeout")
    }

    override fun onDestroy() {
        stopTracking("service_destroyed")
        super.onDestroy()
    }

    // ------------------------------------------------------------------ helpers

    private fun foregroundType(): Int = ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION

    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun buildNotification(): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Background location",
                NotificationManager.IMPORTANCE_LOW
            )
            channel.description = "Shown while the app tracks your location in the background."
            channel.setShowBadge(false)
            manager.createNotificationChannel(channel)
        }

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("TODOListApp")
            .setContentText("Tracking your location in the background.")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .setOnlyAlertOnce(true)

        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        if (launchIntent != null) {
            builder.setContentIntent(
                PendingIntent.getActivity(
                    this,
                    0,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
        }

        return builder.build()
    }

    // ------------------------------------------------------------------ upload

    private fun uploadLocationThrottled(location: Location) {
        val apiUrl = uploadApiUrl ?: return
        val token = uploadToken ?: return

        val now = System.currentTimeMillis()
        val moved = if (lastUploadedLatitude.isNaN()) {
            Double.MAX_VALUE
        } else {
            distanceMeters(
                lastUploadedLatitude, lastUploadedLongitude,
                location.latitude, location.longitude
            )
        }

        if (now - lastUploadAt < UPLOAD_MIN_INTERVAL_MS && moved < UPLOAD_MIN_DISTANCE_METERS) {
            return
        }

        lastUploadAt = now
        lastUploadedLatitude = location.latitude
        lastUploadedLongitude = location.longitude

        uploadExecutor.execute {
            postLocation(apiUrl, token, location)
        }
    }

    private fun postLocation(apiUrl: String, token: String, location: Location) {
        try {
            val endpoint = if (apiUrl.endsWith("/User/location")) {
                apiUrl
            } else {
                apiUrl.trimEnd('/') + "/User/location"
            }

            val connection = URL(endpoint).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = "POST"
                connection.connectTimeout = 10000
                connection.readTimeout = 10000
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("Authorization", "Bearer $token")

                val body = JSONObject().apply {
                    put("latitude", location.latitude)
                    put("longitude", location.longitude)
                    put("accuracy", location.accuracy.toDouble())
                }

                OutputStreamWriter(connection.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(body.toString())
                    writer.flush()
                }

                val code = connection.responseCode
                if (code !in 200..299) {
                    Log.w(TAG, "Location upload failed with HTTP $code")
                }
            } finally {
                connection.disconnect()
            }
        } catch (error: Exception) {
            Log.w(TAG, "Location upload error: ${error.message}")
        }
    }

    private fun distanceMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val earthRadius = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2)
        return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    }
}