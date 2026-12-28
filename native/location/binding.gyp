{
  "targets": [
    {
      "target_name": "location",
      "sources": ["location.mm"],
      "xcode_settings": {
        "OTHER_CFLAGS": ["-fobjc-arc"],
        "MACOSX_DEPLOYMENT_TARGET": "12.0"
      },
      "link_settings": { "libraries": ["-framework Foundation", "-framework CoreLocation"] }
    }
  ]
}
