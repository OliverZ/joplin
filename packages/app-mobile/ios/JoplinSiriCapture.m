#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(JoplinSiriCapture, NSObject)

RCT_EXTERN_METHOD(pendingRequests:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(beginCommit:(NSString *)requestId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(complete:(NSString *)requestId status:(NSString *)status resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)

@end
