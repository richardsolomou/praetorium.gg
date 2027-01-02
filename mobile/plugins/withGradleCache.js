const { withGradleProperties } = require('expo/config-plugins')

const SETTINGS = {
  // Prebuild throws the Android project away, so only the machine's shared cache carries compiled tasks to the next build.
  'org.gradle.caching': 'true',
  // Expo's 2 GB heap and 512 MB of metaspace run out during a release build, which ends the daemon.
  'org.gradle.jvmargs': '-Xmx4096m -XX:MaxMetaspaceSize=1024m',
}

module.exports = (config) =>
  withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter((entry) => entry.type !== 'property' || !(entry.key in SETTINGS))
    for (const [key, value] of Object.entries(SETTINGS)) mod.modResults.push({ type: 'property', key, value })
    return mod
  })
