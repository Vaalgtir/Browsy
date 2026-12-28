// Autorisation macOS de localisation (Service de localisation).
//
// Chromium attend cet accord avant de chercher la position, mais ne le demande pas lui-même : dans
// Chrome, c'est l'interface du navigateur qui s'en charge, et Electron ne le fait pas. Sans cette
// demande, navigator.geolocation ne répond jamais, ni position ni erreur.
#import <CoreLocation/CoreLocation.h>
#include <node_api.h>

/** Gardé en vie : macOS retire sa demande d'accord si le gestionnaire est libéré. */
static CLLocationManager *Manager(void) {
  static CLLocationManager *manager;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ manager = [CLLocationManager new]; });
  return manager;
}

/** status() : « allowed », « denied » ou « undetermined » (jamais demandé). */
static napi_value Status(napi_env env, napi_callback_info info) {
  const char *status = "denied";
  switch (Manager().authorizationStatus) {
    case kCLAuthorizationStatusNotDetermined: status = "undetermined"; break;
    case kCLAuthorizationStatusAuthorizedAlways: status = "allowed"; break;
    default: break;
  }
  napi_value result;
  napi_create_string_utf8(env, status, NAPI_AUTO_LENGTH, &result);
  return result;
}

/** request() : affiche la demande de macOS. Chromium observe la réponse de son côté. */
static napi_value Request(napi_env env, napi_callback_info info) {
  [Manager() requestWhenInUseAuthorization];
  return NULL;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
    {"status", NULL, Status, NULL, NULL, NULL, napi_default, NULL},
    {"request", NULL, Request, NULL, NULL, NULL, napi_default, NULL},
  };
  napi_define_properties(env, exports, 2, properties);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
