package com.dyldraw.cloud

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.*
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.firebase.auth.*
import kotlinx.coroutines.*
import kotlinx.coroutines.tasks.await

data class Profile(val uid: String, val email: String, val name: String)

class Accounts(
    private val app: Application,
    private val scope: CoroutineScope,
    private val notify: (String) -> Unit,
    private val change: (Profile?) -> Unit,
    private val beforeSignOut: suspend () -> Unit,
) {
    val services = Services.from(app)
    private val auth = services?.auth

    private fun user() =
        auth?.currentUser?.let { Profile(it.uid, it.email.orEmpty(), it.displayName.orEmpty()) }

    var profile by mutableStateOf(user())
        private set

    var busy by mutableStateOf(false)
        private set

    var error by mutableStateOf<String?>(null)
        private set

    private val listener = FirebaseAuth.AuthStateListener { update() }

    fun start() {
        auth?.addAuthStateListener(listener)
    }

    fun close() {
        auth?.removeAuthStateListener(listener)
    }

    private fun update() {
        val next = user()
        if (profile != next) {
            profile = next
            change(next)
        }
    }

    fun submit(email: String, password: String, create: Boolean, name: String) = run {
        services!!.email(email, password, create, name)
    }

    fun google(activity: ComponentActivity) = run {
        if (services?.google(activity) != true)
            error = "Add a Google account to this device or sign in with email."
    }

    fun reset(email: String) = run {
        auth!!.sendPasswordResetEmail(email.trim()).await()
        notify("Check your email for a reset link.")
    }

    fun signOut() = run {
        beforeSignOut()
        auth!!.signOut()
        runCatching {
            CredentialManager.create(app).clearCredentialState(ClearCredentialStateRequest())
        }
    }

    private fun run(action: suspend () -> Unit) {
        if (busy || auth == null) return
        busy = true
        error = null
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (_: GetCredentialCancellationException) {
                /* The chooser was dismissed. */
            } catch (e: Exception) {
                error =
                    when (e) {
                        is FirebaseAuthWeakPasswordException -> "Choose a longer password."
                        is FirebaseAuthUserCollisionException ->
                            "There’s an account with this email. Try signing in."
                        is FirebaseAuthInvalidCredentialsException,
                        is FirebaseAuthInvalidUserException -> "Check your email and password."
                        else -> "Couldn't reach your account. Check your connection and try again."
                    }
            } finally {
                busy = false
                update()
            }
        }
    }
}
