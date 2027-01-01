package org.edgeever.keyboard

import android.content.Context
import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class EdgeEverKeyboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EdgeEverKeyboard")

    Function("show") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread {
        // Prefer the already-focused WebView (TipTap just focused it). Only fall back to
        // the largest visible WebView when nothing editable is focused — avoids attaching
        // the IME to a read-only detail WebView that happens to be larger.
        val focusedView = (activity.currentFocus as? WebView)?.takeIf { it.isShown && it.width > 0 && it.height > 0 }
          ?: findLargestVisibleWebView(activity.window.decorView)
          ?: activity.currentFocus
          ?: return@runOnUiThread
        val inputMethodManager = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        focusedView.requestFocus()
        focusedView.post {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            focusedView.windowInsetsController?.show(WindowInsets.Type.ime())
          } else {
            inputMethodManager.showSoftInput(focusedView, InputMethodManager.SHOW_IMPLICIT)
          }
        }
      }
      true
    }

    Function("setNavigationBarAppearance") { isDark: Boolean ->
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread {
        val window = activity.window ?: return@runOnUiThread
        val useLightNavBarIcons = !isDark
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          window.isNavigationBarContrastEnforced = false
        }
        window.navigationBarColor = if (isDark) Color.parseColor("#1D1E20") else Color.parseColor("#FFFFFF")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          val mask = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
          window.insetsController?.setSystemBarsAppearance(if (useLightNavBarIcons) mask else 0, mask)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          @Suppress("DEPRECATION")
          val flags = window.decorView.systemUiVisibility
          @Suppress("DEPRECATION")
          window.decorView.systemUiVisibility = if (useLightNavBarIcons) {
            flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
          } else {
            flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
          }
        }
      }
      true
    }

    Function("getWebViewPackageInfo") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return@Function null
      }
      try {
        val packageInfo = WebView.getCurrentWebViewPackage() ?: return@Function null
        val packageName = packageInfo.packageName?.trim().orEmpty()
        val versionName = packageInfo.versionName?.trim().orEmpty()
        if (packageName.isEmpty() && versionName.isEmpty()) {
          return@Function null
        }
        mapOf(
          "packageName" to packageName,
          "versionName" to versionName
        )
      } catch (_: Throwable) {
        null
      }
    }
  }

  private fun findLargestVisibleWebView(root: View): WebView? {
    val webViews = mutableListOf<WebView>()

    fun collect(view: View) {
      if (view is WebView && view.isShown && view.width > 0 && view.height > 0) {
        webViews.add(view)
      }
      if (view is ViewGroup) {
        for (index in 0 until view.childCount) {
          collect(view.getChildAt(index))
        }
      }
    }

    collect(root)
    return webViews.maxByOrNull { it.width.toLong() * it.height.toLong() }
  }
}
