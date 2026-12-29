package com.dyldraw.cloud

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.credentials.*
import androidx.credentials.exceptions.NoCredentialException
import com.dyldraw.BuildConfig
import com.dyldraw.R
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.firestore.MemoryCacheSettings
import com.google.firebase.storage.FirebaseStorage
import kotlinx.coroutines.tasks.await

/**
 * BoardStore owns the durable offline copy. A Firestore cache is never treated as an
 * acknowledgement.
 */
class Services private constructor(app: FirebaseApp, emulators: Boolean) {
    val auth = FirebaseAuth.getInstance(app)
    val db = FirebaseFirestore.getInstance(app)
    val storage = FirebaseStorage.getInstance(app)
    val googleClient = app.applicationContext.getString(R.string.default_web_client_id)

    init {
        db.firestoreSettings =
            FirebaseFirestoreSettings.Builder()
                .setLocalCacheSettings(MemoryCacheSettings.newBuilder().build())
                .build()
        if (emulators) {
            auth.useEmulator("10.0.2.2", 9099)
            db.useEmulator("10.0.2.2", 8085)
            storage.useEmulator("10.0.2.2", 9199)
        }
    }

    suspend fun google(activity: ComponentActivity): Boolean {
        val request =
            GetCredentialRequest.Builder()
                .addCredentialOption(GetSignInWithGoogleOption.Builder(googleClient).build())
                .build()
        val credential =
            try {
                CredentialManager.create(activity).getCredential(activity, request).credential
            } catch (_: NoCredentialException) {
                return false
            }
        require(
            credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        )
        val token = GoogleIdTokenCredential.createFrom(credential.data).idToken
        auth.signInWithCredential(GoogleAuthProvider.getCredential(token, null)).await()
        return true
    }

    suspend fun email(email: String, password: String, create: Boolean, name: String) {
        if (!create) {
            auth.signInWithEmailAndPassword(email.trim(), password).await()
            return
        }
        val user =
            auth.createUserWithEmailAndPassword(email.trim(), password).await().user ?: return
        if (name.isNotBlank())
            user
                .updateProfile(
                    UserProfileChangeRequest.Builder().setDisplayName(name.trim().take(64)).build()
                )
                .await()
    }

    companion object {
        private var primary: Services? = null

        @Synchronized
        fun from(app: Application): Services? {
            primary?.let {
                return it
            }
            val service =
                when {
                    BuildConfig.EMULATORS -> demo(app, "dyldraw-demo")
                    BuildConfig.BUILD_TYPE == "qa" -> return null
                    else -> Services(FirebaseApp.initializeApp(app) ?: return null, false)
                }
            primary = service
            return service
        }

        /** Also used to create an independent peer in the emulator integration tests. */
        fun demo(app: Application, name: String): Services {
            check(BuildConfig.EMULATORS && BuildConfig.BUILD_TYPE == "qa")
            val options =
                FirebaseOptions.Builder()
                    .setProjectId("demo-dyldraw")
                    .setApplicationId("1:1234567890:android:0123456789abcdef")
                    .setApiKey("demo-api-key")
                    .setStorageBucket("demo-dyldraw.appspot.com")
                    .build()
            return Services(FirebaseApp.initializeApp(app, options, name), true)
        }
    }
}
