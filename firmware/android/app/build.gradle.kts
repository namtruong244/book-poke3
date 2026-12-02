plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.pokeframe"
    compileSdk = 34

    defaultConfig {
        applicationId = "dev.pokeframe"
        minSdk = 29          // BOOX Poke 3 = Android 10 (API 29)
        // 28: vẫn được bật/tắt Wi-Fi bằng WifiManager (API 29 chặn) để tắt Wi-Fi khi ngủ.
        // App cài tay (sideload), không lên Play Store nên không bị ràng buộc targetSdk.
        targetSdk = 28
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Ký tạm bằng debug key để cài sideload dễ dàng; thay bằng keystore riêng nếu muốn.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    lint {
        disable += "ExpiredTargetSdkVersion"
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.exifinterface:exifinterface:1.3.7")
    implementation("org.nanohttpd:nanohttpd:2.3.1")

    // (Tuỳ chọn) Onyx SDK để gọi full-refresh GC trực tiếp. App tự dò bằng reflection,
    // không có SDK vẫn chạy (dùng kiểu "nháy đen-trắng" thay thế).
    // implementation("com.onyx.android.sdk:onyxsdk-device:1.2.31")
    // implementation("org.lsposed.hiddenapibypass:hiddenapibypass:4.3")
}
