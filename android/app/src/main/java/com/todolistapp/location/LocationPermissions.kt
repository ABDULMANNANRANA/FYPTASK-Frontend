package com.todolistapp.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat

/**
 * Permission helpers shared by the service and the React Native module.
 *
 * Android splits location into two independent grants:
 *
 *   ACCESS_FINE_LOCATION        — "while using the app" (already used by the
 *                                 existing foreground features)
 *   ACCESS_BACKGROUND_LOCATION  — "allow all the time" (Android 10+, API 29)
 *
 * On Android 11+ the second one can only be requested by taking the user to
 * the system settings page; a runtime dialog asking for both at once is
 * ignored. [BackgroundLocationModule.requestBackgroundPermission] handles that
 * properly instead of pretending a dialog will appear.
 */
internal object LocationPermissions {

    fun hasFineLocation(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        val coarse = ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        return fine || coarse
    }

    /**
     * True when the app may read location while it is not in the foreground.
     * Below Android 10 the foreground grant is sufficient, so this reports true
     * — claiming otherwise would needlessly hide the feature on older phones.
     */
    fun hasBackgroundLocation(context: Context): Boolean {
        if (!hasFineLocation(context)) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true

        return ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_BACKGROUND_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
    }

    /**
     * Distinguishes "never asked / can still ask" from "permanently denied",
     * which is what decides between showing a dialog and sending the user to
     * Settings.
     */
    fun isPermanentlyDenied(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
        if (hasFineLocation(context)) return false

        val activity = context as? android.app.Activity ?: return false

        return !androidx.core.app.ActivityCompat.shouldShowRequestPermissionRationale(
            activity, Manifest.permission.ACCESS_FINE_LOCATION
        )
    }
}