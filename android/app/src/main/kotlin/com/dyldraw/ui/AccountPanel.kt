package com.dyldraw.ui

import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.dp
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.cloud.SyncStatus
import com.dyldraw.editor.*

val Workspace.accountIcon
    get() =
        when (syncStatus) {
            SyncStatus.Current -> I.lucide_ic_cloud_check
            SyncStatus.Connecting,
            SyncStatus.Sending -> I.lucide_ic_refresh_cw
            SyncStatus.Offline -> I.lucide_ic_cloud_off
            SyncStatus.Error,
            SyncStatus.Large -> I.lucide_ic_cloud_alert
            SyncStatus.Local -> I.lucide_ic_circle_user_round
        }

val Workspace.accountLabel
    get() =
        when {
            accounts.profile != null -> "Account · ${syncStatus.label}"
            accounts.services != null -> "Sign in"
            else -> "Account"
        }

@Composable
fun AccountPanel(ws: Workspace) {
    val e = ws.editor
    val auth = ws.accounts
    val user = auth.profile
    if (auth.services == null) {
        Section("On this device")
        Hint("This build keeps boards on your device. Export a drawing to open it somewhere else.")
    } else if (user == null) {
        SignIn(ws)
    } else {
        Text(user.name.ifBlank { user.email }, style = type.headlineSmallEmphasized)
        if (user.name.isNotBlank()) Hint(user.email)
        Spacer(Modifier.height(10.dp))
        Option(ws.accountIcon, ws.syncStatus.label) { ws.sync?.retry() }
        if (ws.syncStatus in listOf(SyncStatus.Error, SyncStatus.Offline)) {
            Option(I.lucide_ic_refresh_cw, "Try again") { ws.sync?.retry() }
        }
        if (ws.guestCount > 0) {
            Section("On this device")
            Hint(
                "Your guest boards stay separate. Copy them into your account to use them on your other devices."
            )
            Option(I.lucide_ic_cloud_upload, "Copy guest boards (${ws.guestCount})") {
                e.confirm =
                    Confirm(
                        "Copy your guest boards?",
                        "A copy of each drawing will be added to ${user.email}. The originals stay here.",
                        "Copy",
                    ) {
                        ws.copyGuestBoards()
                    }
            }
        }
    }
    HorizontalDivider(Modifier.padding(vertical = 12.dp))
    Option(I.lucide_ic_user_round, "Name for comments") {
        e.prompt =
            Prompt("Name for comments", e.defaultAuthor.name, "Your name", singleLine = true) {
                e.defaultAuthor = e.defaultAuthor.copy(name = it.trim().take(64))
                ws.preferences()
            }
    }
    Option(I.lucide_ic_share_2, "Share and export") { e.panel = Panel.Share }
    if (user != null) {
        Option(I.lucide_ic_log_out, "Sign out", enabled = !auth.busy) {
            if (ws.syncStatus == SyncStatus.Current) auth.signOut()
            else
                e.confirm =
                    Confirm(
                        "Sign out?",
                        "Some changes are still on this device. Sign in to this account again to finish syncing.",
                        "Sign out",
                    ) {
                        auth.signOut()
                    }
        }
    }
}

@Composable
private fun SignIn(ws: Workspace) {
    val auth = ws.accounts
    val activity = LocalActivity.current as? ComponentActivity
    var create by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    // Passwords must not enter saved instance state or board storage.
    val password = remember { TextFieldState() }
    var visible by remember { mutableStateOf(false) }
    val enabled = !auth.busy && "@" in email && password.text.isNotEmpty()
    fun submit() {
        if (enabled) auth.submit(email, password.text.toString(), create, name)
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Hint(
            "Open your boards on any device. Guest boards stay here unless you choose to copy them."
        )
        if (activity != null && !auth.services?.googleClient.isNullOrBlank()) {
            Action("Continue with Google", Modifier.fillMaxWidth(), enabled = !auth.busy) {
                auth.google(activity)
            }
        }
        Choices(listOf("Sign in", "Create account"), if (create) 1 else 0) { create = it == 1 }
        if (create) Field(name, { name = it }, "Name")
        OutlinedTextField(
            email,
            { email = it },
            Modifier.fillMaxWidth(),
            label = { Text("Email") },
            keyboardOptions =
                KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            shape = card,
            singleLine = true,
            textStyle = type.bodyLarge,
        )
        OutlinedSecureTextField(
            password,
            Modifier.fillMaxWidth(),
            label = { Text("Password") },
            textObfuscationMode =
                if (visible) TextObfuscationMode.Visible else TextObfuscationMode.Hidden,
            trailingIcon = {
                KeyButton(
                    if (visible) I.lucide_ic_eye_off else I.lucide_ic_eye,
                    if (visible) "Hide password" else "Show password",
                ) {
                    visible = !visible
                }
            },
            keyboardOptions =
                KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            onKeyboardAction = { submit() },
            shape = card,
            textStyle = type.bodyLarge,
        )
        auth.error?.let {
            Text(
                it,
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                color = colors.error,
            )
        }
        if (auth.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        Action(
            if (create) "Create account" else "Sign in",
            Modifier.fillMaxWidth(),
            primary = true,
            enabled = enabled,
            onClick = ::submit,
        )
        if (!create)
            TextButton(onClick = { auth.reset(email) }, enabled = !auth.busy && "@" in email) {
                Text("Send password reset email")
            }
    }
}
