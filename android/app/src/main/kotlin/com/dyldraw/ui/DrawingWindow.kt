package com.dyldraw.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.*
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Dialog
import androidx.window.layout.FoldingFeature
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.model.Box as Bounds
import com.dyldraw.storage.Documents
import kotlinx.coroutines.flow.receiveAsFlow

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun DrawingWindow(ws: Workspace, docs: Documents, fold: FoldingFeature?) {
    val snack = remember { SnackbarHostState() }
    LaunchedEffect(ws) {
        ws.notices.receiveAsFlow().collect { notice ->
            if (
                snack.showSnackbar(notice.text, notice.action, duration = SnackbarDuration.Short) ==
                    SnackbarResult.ActionPerformed
            )
                notice.perform()
        }
    }
    val e = ws.editor
    DisposableEffect(e, docs) {
        e.openLink = docs::openLink
        onDispose {
            e.openLink = {}
            e.panHeld = false
        }
    }
    BackHandler(
        enabled =
            e.panel != null ||
                e.cropping != null ||
                e.selection.isNotEmpty() ||
                e.presenting != null ||
                e.zen ||
                e.thread != null ||
                e.tool !in listOf(Tool.Pen, Tool.Select)
    ) {
        e.back()
    }
    var origin by remember { mutableStateOf(Offset.Zero) }
    val density = LocalDensity.current.density
    val hinge = fold?.let {
        val vertical = it.orientation == FoldingFeature.Orientation.VERTICAL
        val b = it.bounds
        if (vertical) Hinge(true, (b.left - origin.x) / density, (b.right - origin.x) / density)
        else Hinge(false, (b.top - origin.y) / density, (b.bottom - origin.y) / density)
    }
    Surface(Modifier.fillMaxSize(), color = colors.background, contentColor = colors.onSurface) {
        BoxWithConstraints(
            Modifier.fillMaxSize()
                .windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout))
                .onGloballyPositioned { origin = it.positionInWindow() }
                .onPreviewKeyEvent { event -> handleKey(ws, docs, event) }
        ) {
            val crop = e.cropping
            val layout =
                workspaceLayout(
                    maxWidth.value,
                    maxHeight.value,
                    hinge,
                    e.panel != null || crop != null,
                )
            val split = layout.posture == Posture.Tabletop || layout.posture == Posture.Book
            if (ws.ready && crop != null) {
                CropScreen(ws, crop, layout)
            } else if (ws.ready) {
                val frame = layout.canvas
                Box(Modifier.region(frame).clipToBounds()) {
                    BoardCanvas(ws, split, Modifier.fillMaxSize().boardDrop(ws, docs))
                    if (
                        e.scene.visible.isEmpty() &&
                            !e.gesture.down &&
                            e.selection.isEmpty() &&
                            !e.zen &&
                            e.tool in listOf(Tool.Pen, Tool.Select) &&
                            !e.readOnly &&
                            e.scene.threads().isEmpty()
                    ) {
                        Welcome(ws, frame.width, frame.height, split)
                    }
                    Controls(ws, frame.width, frame.height, split, docs::openImage)
                    WorkshopStatus(ws, frame.width)
                    if (ws.problem != null) {
                        Surface(
                            Modifier.align(Alignment.Center).padding(20.dp),
                            shape = island,
                            shadowElevation = 4.dp,
                        ) {
                            Column(Modifier.padding(16.dp)) {
                                Text(ws.problem.orEmpty(), color = colors.error)
                                Action("Try again") { ws.flush() }
                            }
                        }
                    }
                    SnackbarHost(
                        snack,
                        Modifier.align(Alignment.BottomCenter)
                            .padding(bottom = if (split) 12.dp else 146.dp),
                    )
                }
                if (layout.support != null) {
                    Surface(
                        Modifier.region(layout.support).padding(4.dp),
                        shape = dialogShape,
                        color = colors.surfaceContainerLow,
                        contentColor = colors.onSurface,
                    ) {
                        Column(Modifier.imePadding()) {
                            if (split && !WindowInsets.isImeVisible) SupportTools(ws, docs)
                            PanelBody(
                                ws,
                                docs,
                                e.panel ?: Panel.Style,
                                pinned = split && e.panel == null,
                            )
                        }
                    }
                } else if (e.panel != null) {
                    PanelSheet(ws, docs, e.panel!!)
                }
                if (ws.busy)
                    Surface(Modifier.fillMaxSize(), color = colors.surface.copy(alpha = .35f)) {
                        Box(contentAlignment = Alignment.Center) {
                            LoadingIndicator(
                                modifier =
                                    Modifier.semantics { contentDescription = "Opening board" }
                            )
                        }
                    }
                Dialogs(ws)
            } else if (ws.problem == null) {
                LoadingIndicator(
                    Modifier.align(Alignment.Center).semantics {
                        contentDescription = "Loading boards"
                    }
                )
            } else {
                Column(
                    Modifier.align(Alignment.Center).padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(ws.problem.orEmpty(), style = type.titleMedium)
                    Action("Try again", primary = true) { ws.load() }
                }
            }
        }
    }
}

internal fun Modifier.region(r: Bounds) =
    absoluteOffset(r.left.dp, r.top.dp).size(r.width.dp, r.height.dp)

private fun Editor.back() {
    when {
        cropping != null -> cropping = null
        thread != null -> thread = null
        panel != null -> panel = null
        presenting != null -> exitSlides()
        zen -> zen = false
        selection.isNotEmpty() -> clearSelection()
        else -> pick(Tool.Select)
    }
}

@Composable
private fun SupportTools(ws: Workspace, docs: Documents) {
    val e = ws.editor
    Column(
        Modifier.fillMaxWidth().padding(10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (e.presenting == null && !e.readOnly) Toolbar(e, docs::openImage)
        Row(
            Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (e.presenting == null) {
                UndoBar(e)
                KeyButton(I.lucide_ic_palette, "Style", active = e.panel == null) { e.panel = null }
            }
            KeyButton(I.lucide_ic_layout_grid, "All boards", active = e.panel == Panel.Boards) {
                e.panel = Panel.Boards
            }
            KeyButton(I.lucide_ic_presentation, "Slides", active = e.panel == Panel.Slides) {
                e.panel = Panel.Slides
            }
            KeyButton(
                I.lucide_ic_message_square_text,
                "Comments",
                active = e.panel == Panel.Comments,
            ) {
                e.panel = Panel.Comments
            }
            KeyButton(I.lucide_ic_layers, "Arrange", active = e.panel == Panel.Arrange) {
                e.panel = Panel.Arrange
            }
        }
        if (e.selection.isNotEmpty()) SelectionButtons(e)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PanelSheet(ws: Workspace, docs: Documents, panel: Panel) {
    val state =
        rememberBottomSheetState(
            initialValue = SheetValue.Hidden,
            enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded),
        )
    ModalBottomSheet(
        onDismissRequest = { ws.editor.panel = null },
        sheetState = state,
        containerColor = colors.surfaceContainerLow,
        contentColor = colors.onSurface,
        shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
    ) {
        Box(Modifier.fillMaxWidth().fillMaxHeight(.82f)) { PanelBody(ws, docs, panel) }
    }
}

@Composable
private fun PanelHeader(panel: Panel, pinned: Boolean, dismiss: () -> Unit) {
    val measurer = rememberTextMeasurer()
    val motion = MaterialTheme.motionScheme
    val spatial = motion.fastSpatialSpec<IntOffset>()
    val effects = motion.fastEffectsSpec<Float>()
    BoxWithConstraints(
        Modifier.fillMaxWidth()
            .semantics { paneTitle = panel.title }
            .padding(start = 20.dp, end = 12.dp, top = 8.dp, bottom = 12.dp)
    ) {
        val compact =
            maxWidth < 280.dp || maxHeight < 340.dp || LocalDensity.current.fontScale > 1.3f
        val available = (maxWidth - if (pinned) 8.dp else 56.dp).coerceAtLeast(1.dp)
        val maxTextWidth = with(LocalDensity.current) { available.roundToPx() }
        val styles =
            if (compact) {
                listOf(
                    type.headlineSmallEmphasized,
                    type.titleLargeEmphasized,
                    type.titleMediumEmphasized,
                )
            } else {
                listOf(
                    type.displaySmallEmphasized,
                    type.headlineLargeEmphasized,
                    type.headlineMediumEmphasized,
                )
            }
        Row(verticalAlignment = Alignment.CenterVertically) {
            AnimatedContent(
                targetState = panel,
                modifier = Modifier.weight(1f).padding(end = 8.dp),
                transitionSpec = {
                    (fadeIn(effects) + slideInVertically(spatial) { it / 4 }) togetherWith
                        fadeOut(effects)
                },
                label = "Panel heading",
            ) { current ->
                val style =
                    remember(current, measurer, maxTextWidth, styles) {
                        styles.firstOrNull {
                            measurer.measure(current.title, it, softWrap = false).size.width <=
                                maxTextWidth
                        } ?: styles.last()
                    }
                Text(
                    current.title,
                    Modifier.semantics { heading() },
                    style = style,
                    color = colors.onSurface,
                    maxLines = 2,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                )
            }
            if (!pinned)
                KeyButton(
                    I.lucide_ic_x,
                    "Close panel",
                    container = colors.surfaceContainerHigh,
                    click = dismiss,
                )
        }
    }
}

@Composable
private fun PanelBody(ws: Workspace, docs: Documents, panel: Panel, pinned: Boolean = false) {
    val e = ws.editor
    Column(Modifier.fillMaxWidth()) {
        PanelHeader(panel, pinned) { e.panel = null }
        if (panel == Panel.Commands || panel == Panel.Help) {
            key(panel) { CommandPanel(ws, docs, panel == Panel.Help) }
            return
        }
        key(panel) {
            Column(
                Modifier.fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
            ) {
                when (panel) {
                    Panel.Menu -> MainMenu(ws, docs)
                    Panel.Boards,
                    Panel.Templates,
                    Panel.Trash -> BoardsPanel(ws, panel, docs)
                    Panel.Add -> AddPanel(e, docs)
                    Panel.Style -> StylePanel(e)
                    Panel.Arrange -> ArrangePanel(ws, docs)
                    Panel.Settings -> SettingsPanel(ws)
                    Panel.Table -> TablePanel(e)
                    Panel.Diagram -> DiagramPanel(e)
                    Panel.Share -> SharePanel(ws, docs)
                    Panel.History -> HistoryPanel(ws)
                    Panel.Find -> FindPanel(ws, docs)
                    Panel.Slides -> SlidePanel(e)
                    Panel.Library -> LibraryPanel(ws, docs)
                    Panel.Commands,
                    Panel.Help -> Unit
                    Panel.Comments -> CommentsPanel(e)
                    Panel.Workshop -> WorkshopPanel(e)
                    Panel.Account -> AccountPanel(ws)
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}

@Composable
private fun Dialogs(ws: Workspace) {
    val e = ws.editor
    e.prompt?.let { prompt ->
        var input by
            rememberSaveable(prompt, stateSaver = TextFieldValue.Saver) {
                mutableStateOf(TextFieldValue(prompt.initial, TextRange(0, prompt.initial.length)))
            }
        val focus = remember { FocusRequester() }
        fun accept() {
            if (prompt.allowEmpty || input.text.isNotBlank()) {
                e.prompt = null
                prompt.accept(input.text)
            }
        }
        fun advance(backwards: Boolean) {
            val id = prompt.cellId ?: return
            accept()
            e.advanceCell(id, backwards)
        }
        Dialog(onDismissRequest = { e.prompt = null }) {
            Surface(shape = dialogShape, color = colors.surface) {
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Text(
                        prompt.title,
                        Modifier.semantics { heading() },
                        style = type.headlineMediumEmphasized,
                    )
                    OutlinedTextField(
                        input,
                        { input = it },
                        Modifier.fillMaxWidth().focusRequester(focus).onPreviewKeyEvent {
                            when {
                                it.type != KeyEventType.KeyDown -> false
                                it.key == Key.Tab && prompt.cellId != null -> {
                                    advance(it.isShiftPressed)
                                    true
                                }
                                it.key == Key.Enter && (prompt.singleLine || it.isCtrlPressed) -> {
                                    accept()
                                    true
                                }
                                it.key == Key.Escape -> {
                                    e.prompt = null
                                    true
                                }
                                else -> false
                            }
                        },
                        textStyle = type.bodyLarge,
                        singleLine = prompt.singleLine,
                        shape = control,
                        placeholder = { Text(prompt.hint) },
                        minLines = if (prompt.singleLine) 1 else 3,
                        maxLines = 10,
                        keyboardActions =
                            androidx.compose.foundation.text.KeyboardActions(onDone = { accept() }),
                    )
                    FlowRow(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (prompt.cellId != null) {
                            KeyButton(I.lucide_ic_chevron_left, "Previous cell") { advance(true) }
                            KeyButton(I.lucide_ic_chevron_right, "Next cell") { advance(false) }
                            Spacer(Modifier.weight(1f))
                        }
                        TextButton(onClick = { e.prompt = null }) { Text("Cancel") }
                        Spacer(Modifier.width(8.dp))
                        Action(
                            prompt.action,
                            primary = true,
                            enabled = prompt.allowEmpty || input.text.isNotBlank(),
                            onClick = ::accept,
                        )
                    }
                }
            }
            LaunchedEffect(prompt) { focus.requestFocus() }
        }
    }
    e.confirm?.let { c ->
        AlertDialog(
            onDismissRequest = { e.confirm = null },
            title = { Text(c.title, style = type.headlineMediumEmphasized) },
            text = { Text(c.note) },
            shape = dialogShape,
            containerColor = colors.surface,
            dismissButton = { TextButton(onClick = { e.confirm = null }) { Text("Cancel") } },
            confirmButton = {
                Action(
                    c.action,
                    primary = c.action in listOf("Copy", "Join", "Open"),
                    danger = c.action in listOf("Delete", "Remove", "Clear"),
                ) {
                    e.confirm = null
                    c.perform()
                }
            },
        )
    }
    e.thread?.let { ThreadDialog(e, it) }
}
