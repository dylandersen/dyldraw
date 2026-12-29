package com.dyldraw

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.*
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import com.dyldraw.storage.Documents
import com.dyldraw.ui.DrawingWindow
import com.dyldraw.ui.DyldrawTheme
import kotlinx.coroutines.flow.map

class MainActivity : ComponentActivity() {
    private val workspace: Workspace by viewModels()
    private lateinit var docs: Documents
    private var pendingIntent by mutableStateOf<Intent?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        docs = Documents(this, workspace)
        if (savedInstanceState == null) pendingIntent = intent
        val folds =
            WindowInfoTracker.getOrCreate(this).windowLayoutInfo(this).map { info ->
                info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull {
                    it.isSeparating || it.occlusionType == FoldingFeature.OcclusionType.FULL
                }
            }
        setContent {
            val dark =
                when (workspace.theme) {
                    "light" -> false
                    "dark" -> true
                    else -> isSystemInDarkTheme()
                }
            val fold by folds.collectAsStateWithLifecycle(initialValue = null)
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            LaunchedEffect(workspace.ready, pendingIntent, workspace.busy) {
                if (workspace.ready && !workspace.busy) {
                    pendingIntent?.let { docs.accept(it) }
                    pendingIntent = null
                }
            }
            DyldrawTheme(workspace.art, dark) {
                DrawingWindow(workspace, docs, fold)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pendingIntent = intent
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) workspace.editor.panHeld = false
    }

    override fun onStart() {
        super.onStart()
        workspace.sharing.foreground(true)
    }

    override fun onStop() {
        workspace.sharing.foreground(false)
        workspace.flush()
        super.onStop()
    }
}
