import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

/**
 * versionCode from the app's version, so that it grows with every version: 1.0.0-beta.10 is 1000010, 1.0.0 is 1000099.
 * Pre-releases count up to 98.
 */
fun versionCodeOf(version: String): Int {
    val m = Regex("""^(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z]+\.(\d+))?$""").find(version)
        ?: throw GradleException("Cannot make a versionCode from version $version")
    val (major, minor, patch, pre) = m.destructured
    return major.toInt() * 1000000 + minor.toInt() * 10000 + patch.toInt() * 100 + (pre.toIntOrNull() ?: 99)
}

// The release key lives outside the repository (see the README, section "Android").
val keyProperties = Properties().apply {
    val path = System.getenv("REPMASTER_KEYSTORE_PROPERTIES")
        ?: "${System.getProperty("user.home")}/.repmaster-android/keystore.properties"
    val propFile = File(path)
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 37
    namespace = "dk.henrikjuhl.repmaster"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "dk.henrikjuhl.repmaster"
        minSdk = 24
        // 36, not 37: from target 37 on, Android 17 asks for a permission of its own (ACCESS_LOCAL_NETWORK) before an app
        // may reach the computer it syncs with. With target 36 the internet permission is enough (see docs/sync.md).
        targetSdk = 36
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0.0")
        versionCode = versionCodeOf(versionName!!)
    }
    signingConfigs {
        if (keyProperties.containsKey("storeFile")) {
            create("release") {
                storeFile = File(keyProperties.getProperty("storeFile"))
                storePassword = keyProperties.getProperty("storePassword")
                keyAlias = keyProperties.getProperty("keyAlias")
                keyPassword = keyProperties.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            signingConfig = signingConfigs.findByName("release")
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
