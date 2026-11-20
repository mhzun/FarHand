// flutter_webrtc/jni 插件链声明 compileSdk 31，但其 androidx 传递依赖要求 34+（AAR metadata 校验）。
// 统一抬升至 36（与宿主一致）。双类型兼容新旧 AGP DSL。
subprojects {
    afterEvaluate {
        val ext = extensions.findByName("android")
        when (ext) {
            is com.android.build.gradle.LibraryExtension -> ext.compileSdk = 36
            is com.android.build.api.dsl.LibraryExtension -> ext.compileSdk = 36
        }
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
subprojects {
    project.evaluationDependsOn(":app")
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
