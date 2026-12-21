// Restauration native des fenêtres macOS (NSWindowRestoration), comme Arc : au lancement, macOS
// rend la fenêtre dans son espace de bureau, plein écran compris, à sa place parmi les bureaux.
//
// macOS demande les fenêtres à restaurer pendant le démarrage, avant que la fenêtre Electron
// existe : on garde sa demande (extendStateRestoration) jusqu'à adopt(), qui lui rend la fenêtre.
#import <Cocoa/Cocoa.h>
#include <node_api.h>

typedef void (^RestoreHandler)(NSWindow *, NSError *);

static NSMutableDictionary<NSString *, RestoreHandler> *Pending(void) {
  static NSMutableDictionary *pending;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ pending = [NSMutableDictionary new]; });
  return pending;
}

@interface BrowsyWindowRestoration : NSObject <NSWindowRestoration>
@end

@implementation BrowsyWindowRestoration
+ (void)restoreWindowWithIdentifier:(NSUserInterfaceItemIdentifier)identifier
                              state:(NSCoder *)state
                  completionHandler:(RestoreHandler)completionHandler {
  Pending()[identifier] = [completionHandler copy];
  [NSApp extendStateRestoration];
}
@end

static NSString *StringArg(napi_env env, napi_value value) {
  char buffer[256];
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, buffer, sizeof buffer, &length) != napi_ok) return nil;
  return [NSString stringWithUTF8String:buffer];
}

/** BrowserWindow.getNativeWindowHandle() : un Buffer qui contient le pointeur de la NSView. */
static NSWindow *WindowArg(napi_env env, napi_value value) {
  void *data = NULL;
  size_t length = 0;
  if (napi_get_buffer_info(env, value, &data, &length) != napi_ok || length < sizeof(void *)) return nil;
  NSView *view = (__bridge NSView *)(*(void **)data);
  return view.window;
}

static napi_value JsBool(napi_env env, bool value) {
  napi_value result;
  napi_get_boolean(env, value, &result);
  return result;
}

/** adopt(handle, identifier) : rend la fenêtre restaurable ; true si macOS la restaure maintenant. */
static napi_value Adopt(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 2) return JsBool(env, false);
  NSWindow *window = WindowArg(env, argv[0]);
  NSString *identifier = StringArg(env, argv[1]);
  if (!window || !identifier) return JsBool(env, false);

  window.identifier = identifier;
  window.restorable = YES;
  window.restorationClass = [BrowsyWindowRestoration class];
  [window invalidateRestorableState];

  RestoreHandler handler = Pending()[identifier];
  if (!handler) return JsBool(env, false);
  [Pending() removeObjectForKey:identifier];
  handler(window, nil);
  [NSApp completeStateRestoration];
  return JsBool(env, true);
}

/** discardPending() : renonce aux fenêtres que macOS proposait et qu'on n'a pas recréées. */
static napi_value DiscardPending(napi_env env, napi_callback_info info) {
  NSError *cancelled = [NSError errorWithDomain:NSCocoaErrorDomain code:NSUserCancelledError userInfo:nil];
  for (NSString *identifier in Pending().allKeys) {
    RestoreHandler handler = Pending()[identifier];
    [Pending() removeObjectForKey:identifier];
    handler(nil, cancelled);
    [NSApp completeStateRestoration];
  }
  return NULL;
}

/**
 * flush() : écrit tout de suite l'état des fenêtres. macOS l'écrit sinon avec quelques secondes de
 * retard, et la fermeture d'Electron ne le force pas : un changement juste avant Cmd+Q serait perdu.
 * API privée d'AppKit, ignorée si elle disparaît.
 */
static napi_value Flush(napi_env env, napi_callback_info info) {
  for (NSWindow *window in NSApp.windows)
    if (window.restorationClass == [BrowsyWindowRestoration class]) [window invalidateRestorableState];
  SEL flush = NSSelectorFromString(@"_flushPersistentState");
  if ([NSApp respondsToSelector:flush]) ((void (*)(id, SEL))[NSApp methodForSelector:flush])(NSApp, flush);
  return NULL;
}

static napi_value Init(napi_env env, napi_value exports) {
  // Garder les fenêtres en quittant (Cmd+Q), comme Arc, sauf si le réglage système dit le contraire.
  [[NSUserDefaults standardUserDefaults] registerDefaults:@{@"NSQuitAlwaysKeepsWindows" : @YES}];
  napi_property_descriptor properties[] = {
    {"adopt", NULL, Adopt, NULL, NULL, NULL, napi_default, NULL},
    {"discardPending", NULL, DiscardPending, NULL, NULL, NULL, napi_default, NULL},
    {"flush", NULL, Flush, NULL, NULL, NULL, napi_default, NULL},
  };
  napi_define_properties(env, exports, 3, properties);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
