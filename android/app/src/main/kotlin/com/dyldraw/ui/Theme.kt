package com.dyldraw.ui

import android.content.res.AssetManager
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em

// The desk and pencil stay recognizable against a board of any color.
val desk = Color(0xff223d59)
private val pencil = Color(0xffffcb3d)

internal val daylight =
    lightColorScheme(
        primary = desk,
        onPrimary = Color.White,
        primaryContainer = pencil,
        onPrimaryContainer = Color(0xff182433),
        inversePrimary = Color(0xffb2d0f4),
        secondary = Color(0xff126b99),
        onSecondary = Color.White,
        secondaryContainer = Color(0xffcbeaff),
        onSecondaryContainer = Color(0xff113f5c),
        tertiary = Color(0xff2784b8),
        onTertiary = Color.White,
        tertiaryContainer = Color(0xffc6f1ec),
        onTertiaryContainer = Color(0xff0d423f),
        background = Color.White,
        onBackground = Color(0xff182433),
        surface = Color.White,
        onSurface = Color(0xff182433),
        surfaceVariant = Color(0xffe1ebf4),
        onSurfaceVariant = Color(0xff44576b),
        inverseSurface = Color(0xff243447),
        inverseOnSurface = Color(0xffedf4fc),
        surfaceContainerLowest = Color.White,
        surfaceContainerLow = Color(0xfff2f7fc),
        surfaceContainer = Color(0xffe9f1f9),
        surfaceContainerHigh = Color(0xffdfeaf5),
        surfaceContainerHighest = Color(0xffd2e2f0),
        surfaceBright = Color.White,
        surfaceDim = Color(0xffd6e1ec),
        outline = Color(0xff67798b),
        outlineVariant = Color(0xffc6d5e3),
        error = Color(0xffae2926),
        onError = Color.White,
        errorContainer = Color(0xffffdad6),
        onErrorContainer = Color(0xff7c1514),
    )

internal val midnight =
    darkColorScheme(
        primary = Color(0xffb2d0f4),
        onPrimary = Color(0xff102b44),
        primaryContainer = Color(0xffffc52e),
        onPrimaryContainer = Color(0xff1a2230),
        inversePrimary = desk,
        secondary = Color(0xff89d2ff),
        onSecondary = Color(0xff002f46),
        secondaryContainer = Color(0xff174967),
        onSecondaryContainer = Color(0xffcbeaff),
        tertiary = Color(0xff6cc3ec),
        onTertiary = Color(0xff00344c),
        tertiaryContainer = Color(0xff194b48),
        onTertiaryContainer = Color(0xffc6f1ec),
        background = Color(0xff121212),
        onBackground = Color(0xffe6eef7),
        surface = Color(0xff121b26),
        onSurface = Color(0xffe6eef7),
        surfaceVariant = Color(0xff293c50),
        onSurfaceVariant = Color(0xffbccddb),
        inverseSurface = Color(0xffdce9f6),
        inverseOnSurface = Color(0xff243447),
        surfaceContainerLowest = Color(0xff0e1620),
        surfaceContainerLow = Color(0xff182433),
        surfaceContainer = Color(0xff1e2e40),
        surfaceContainerHigh = Color(0xff283b50),
        surfaceContainerHighest = Color(0xff324960),
        surfaceBright = Color(0xff394e62),
        surfaceDim = Color(0xff101a24),
        outline = Color(0xff8e9fb2),
        outlineVariant = Color(0xff42566a),
        error = Color(0xffffb4ac),
        onError = Color(0xff690007),
        errorContainer = Color(0xff772322),
        onErrorContainer = Color(0xffffdad6),
    )

// The four starters echo the drawing palette on the canvas.
internal fun ColorScheme.templateSurface(id: String): Color =
    when (id) {
        "flowchart" -> secondaryContainer
        "kanban" -> if (surface.luminance() < .5f) Color(0xff3e315a) else Color(0xffeae1ff)
        "mindmap" -> tertiaryContainer
        "phone" -> if (surface.luminance() < .5f) Color(0xff4b303b) else Color(0xffffe2e1)
        else -> surfaceContainer
    }

val colors: ColorScheme
    @Composable get() = MaterialTheme.colorScheme
val type: Typography
    @Composable get() = MaterialTheme.typography
val LocalDark = staticCompositionLocalOf { false }
val control = RoundedCornerShape(12.dp)
val island = RoundedCornerShape(20.dp)
val card = RoundedCornerShape(16.dp)
val dialogShape = RoundedCornerShape(28.dp)

private const val Cabinet = "CabinetGrotesk-Variable.ttf"

private fun cabinetFamily(assets: AssetManager): FontFamily {
    // The licensed typeface is optional on fresh checkouts. See android/get-font.sh.
    if (assets.list("")?.contains(Cabinet) != true) return FontFamily.SansSerif
    return FontFamily(
        (400..900 step 100).map { weight ->
            Font(
                path = Cabinet,
                assetManager = assets,
                weight = FontWeight(weight),
                variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
            )
        }
    )
}

internal fun deskTypography(family: FontFamily): Typography {
    val scale = Typography(fontFamily = family)
    // Keep the M3 sizes, line heights, and Android font scaling. Give Cabinet's
    // broad black cut to short display text and leave reading text at book weight.
    fun TextStyle.heavier(weight: Int, tracking: Float = 0f) =
        copy(fontWeight = FontWeight(weight), letterSpacing = tracking.em)
    return scale.copy(
        displayLarge = scale.displayLarge.heavier(700, -.02f),
        displayMedium = scale.displayMedium.heavier(700, -.02f),
        displaySmall = scale.displaySmall.heavier(700, -.015f),
        displayLargeEmphasized = scale.displayLarge.heavier(900, -.005f),
        displayMediumEmphasized = scale.displayMedium.heavier(900, -.005f),
        displaySmallEmphasized = scale.displaySmall.heavier(900),
        headlineLarge = scale.headlineLarge.heavier(600, -.01f),
        headlineMedium = scale.headlineMedium.heavier(600, -.01f),
        headlineSmall = scale.headlineSmall.heavier(600, -.01f),
        headlineLargeEmphasized = scale.headlineLarge.heavier(800, -.015f),
        headlineMediumEmphasized = scale.headlineMedium.heavier(800, -.015f),
        headlineSmallEmphasized = scale.headlineSmall.heavier(800, -.01f),
        titleLarge = scale.titleLarge.heavier(600),
        titleLargeEmphasized = scale.titleLarge.heavier(800, -.005f),
        titleMediumEmphasized = scale.titleMedium.heavier(700),
        titleSmallEmphasized = scale.titleSmall.heavier(700),
        labelLarge = scale.labelLarge.heavier(600),
        labelLargeEmphasized = scale.labelLarge.heavier(700),
        labelMediumEmphasized = scale.labelMedium.heavier(700),
        labelSmallEmphasized = scale.labelSmall.heavier(700),
    )
}

@Composable
fun DyldrawTheme(dark: Boolean, content: @Composable () -> Unit) {
    val assets = LocalContext.current.assets
    val typography = remember(assets) { deskTypography(cabinetFamily(assets)) }
    CompositionLocalProvider(LocalDark provides dark) {
        MaterialExpressiveTheme(
            colorScheme = if (dark) midnight else daylight,
            typography = typography,
            motionScheme = remember { MotionScheme.expressive() },
            content = content,
        )
    }
}
