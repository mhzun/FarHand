pluginManagement {
    val flutterSdkPath =
        run {
            val properties = java.util.Properties()
            file("local.properties").inputStream().use { properties.load(it) }
            val flutterSdkPath = properties.getProperty("flutter.sdk")
            require(flutterSdkPath != null) { "flutter.sdk not set in local.properties" }
            flutterSdkPath
        }

    includeBuild("$flutterSdkPath/packages/flutter_tools/gradle")

    repositories {
        // 国内镜像优先（本环境 dl.google.com 不可达，见 docs/build-environment.md）；官方源兜底。
        maven("https://maven.aliyun.com/repository/google")
        maven("https://maven.aliyun.com/repository/central")
        maven("https://maven.aliyun.com/repository/gradle-plugin")
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

// 仓库作用域实测结论（RUNLOG 卡2）：全局 init（GRADLE_USER_HOME=E:/Dev/cache/gradle/init.d/00-mirrors.gradle）
// 设置了 PREFER_SETTINGS，项目级仓库全部被忽略；故在此显式 clear 后重建确定性仓库表，引擎仓库置首。
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.PREFER_SETTINGS)
    repositories.clear()
    repositories {
        // io.flutter 引擎构件：aliyun 无镜像（404 实测），必须命中 flutter-io.cn/download.flutter.io
        maven("https://storage.flutter-io.cn/download.flutter.io")
        maven("https://maven.aliyun.com/repository/google")
        maven("https://maven.aliyun.com/repository/central")
        maven("https://maven.aliyun.com/repository/gradle-plugin")
        // flutter_webrtc 依赖 com.github.davidliu:audioswitch（JitPack 构件）
        maven("https://jitpack.io")
        google()
        mavenCentral()
    }
}

plugins {
    id("dev.flutter.flutter-plugin-loader") version "1.0.0"
    id("com.android.application") version "9.3.1" apply false
    id("org.jetbrains.kotlin.android") version "2.4.20" apply false
}

include(":app")
