import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// A Firebase registration is optional. Only emit public settings for a matching
// Android client. The isolated QA build always uses the local demo project.
fun firebaseResources(variant: String, packageName: String): Map<String, String> {
    if (variant == "qa") return emptyMap()
    val source =
        listOf(file("src/$variant/google-services.json"), file("google-services.json"))
            .firstOrNull { it.isFile } ?: return emptyMap()
    val config =
        JsonSlurper()
            .parseText(
                providers
                    .fileContents(layout.projectDirectory.file(source.relativeTo(projectDir).path))
                    .asText
                    .get()
            ) as Map<*, *>
    val projectInfo = config["project_info"] as Map<*, *>
    val app =
        (config["client"] as List<*>).filterIsInstance<Map<*, *>>().firstOrNull {
            val client = it["client_info"] as Map<*, *>
            (client["android_client_info"] as? Map<*, *>)?.get("package_name") == packageName
        } ?: return emptyMap()
    val web =
        (app["oauth_client"] as? List<*>)?.filterIsInstance<Map<*, *>>()?.firstOrNull {
            it["client_type"] == 3
        }
    val api = (app["api_key"] as List<*>).first() as Map<*, *>
    return mapOf(
        "google_app_id" to (app["client_info"] as Map<*, *>)["mobilesdk_app_id"] as String,
        "google_api_key" to api["current_key"] as String,
        "google_storage_bucket" to projectInfo["storage_bucket"] as String,
        "project_id" to projectInfo["project_id"] as String,
        "gcm_defaultSenderId" to projectInfo["project_number"] as String,
        "default_web_client_id" to (web?.get("client_id") as? String).orEmpty(),
    )
}

// Share the brand artwork with the site. No Node or browser runtime is needed.
abstract class CopyArtwork : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val images: ConfigurableFileCollection
    @get:OutputDirectory abstract val outputDir: DirectoryProperty

    @TaskAction
    fun copy() {
        val folder = outputDir.get().dir("drawable-nodpi").asFile
        folder.deleteRecursively()
        images.forEach { it.copyTo(folder.resolve(it.name.replace('-', '_'))) }
    }
}

androidComponents.onVariants { variant ->
    val artwork =
        tasks.register<CopyArtwork>(
            "copy${variant.name.replaceFirstChar { it.uppercase() }}Artwork"
        ) {
            images.from(
                fileTree("../../public") { include("mascot*.webp", "android-chrome-512x512.png") }
            )
        }
    variant.sources.res?.addGeneratedSourceDirectory(artwork, CopyArtwork::outputDir)
}

android {
    namespace = "com.dyldraw"
    compileSdk { version = release(37) { minorApiLevel = 1 } }

    defaultConfig {
        applicationId = "com.dyldraw.android"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("boolean", "EMULATORS", "false")
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
        }
        // Instrumentation gets a separate install and workspace. It can never use production
        // credentials.
        create("qa") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".qa"
            matchingFallbacks += "debug"
            val emulators = providers.gradleProperty("dyldraw.emulators").orNull == "true"
            buildConfigField("boolean", "EMULATORS", emulators.toString())
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    buildTypes.configureEach {
        val values = firebaseResources(name, "com.dyldraw.android" + applicationIdSuffix.orEmpty())
        (mapOf("default_web_client_id" to "") + values).forEach { (key, value) ->
            resValue("string", key, value)
        }
    }
    testBuildType = "qa"
    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].assets.directories.add(rootProject.file("fonts").path)
    packaging.resources.excludes += setOf("META-INF/AL2.0", "META-INF/LGPL2.1")
}

// JVM tests read these shared drawings directly from disk.
tasks.withType<Test>().configureEach {
    inputs.file("src/main/assets/catalog.json").withPathSensitivity(PathSensitivity.RELATIVE)
    inputs
        .dir("../../packages/excalidraw/tests/fixtures")
        .withPathSensitivity(PathSensitivity.RELATIVE)
}

dependencies {
    val compose = platform("androidx.compose:compose-bom:2026.11.01")
    implementation(compose)
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    // Google identity also brings in Fragment. Keep it compatible with Activity Result APIs.
    implementation("androidx.fragment:fragment:1.9.2")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.11.1")
    implementation("androidx.window:window:1.5.1")
    implementation("com.composables:icons-lucide-android:2.2.1")
    implementation("com.google.code.gson:gson:2.15.0")
    implementation("com.caverock:androidsvg-aar:1.4")
    implementation("com.google.zxing:core:3.6.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")
    implementation("com.google.firebase:firebase-storage")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.11.0")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.1")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation(compose)
    androidTestImplementation("androidx.window:window-testing:1.5.1")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    "qaImplementation"("androidx.compose.ui:ui-test-manifest")
}
