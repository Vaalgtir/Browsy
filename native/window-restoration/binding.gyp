{
  "targets": [
    {
      "target_name": "window_restoration",
      "sources": ["restoration.mm"],
      "xcode_settings": {
        "OTHER_CFLAGS": ["-fobjc-arc"],
        "MACOSX_DEPLOYMENT_TARGET": "12.0"
      },
      "link_settings": { "libraries": ["-framework Cocoa"] }
    }
  ]
}
