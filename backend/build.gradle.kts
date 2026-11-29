import java.util.Properties

plugins {
    application
}

java {
    toolchain { languageVersion = JavaLanguageVersion.of(25) }
}

repositories { mavenCentral() }

// IBKR's official Java client is not committed (ADR 0005). It is read from the local
// TWS API install, whose path is in local.properties.
val local = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.reader().use { load(it) }
}
val twsApiDir = local.getProperty("twsApiDir")
    ?: throw GradleException("Set twsApiDir in backend/local.properties (see local.properties.example).")
val ibClient = fileTree("$twsApiDir/source/javaclient") { include("TwsApi.jar", "jars/protobuf-java-*.jar") }
if (ibClient.isEmpty) throw GradleException("No TwsApi.jar under $twsApiDir/source/javaclient. Check twsApiDir in backend/local.properties.")

dependencies {
    implementation(ibClient)
    implementation("io.javalin:javalin:7.3.0")
    implementation("com.fasterxml.jackson.core:jackson-databind:2.23.0")
    implementation("org.slf4j:slf4j-simple:2.0.20")

    testImplementation(platform("org.junit:junit-bom:6.1.3"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

application {
    mainClass = "trading.backend.Main"
}

tasks.test { useJUnitPlatform() }
