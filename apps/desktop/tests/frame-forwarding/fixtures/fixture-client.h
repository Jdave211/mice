#pragma once
#include "transport.h"
typedef struct mice_frame_forwarding_client mice_frame_forwarding_client;
typedef struct mice_frame_forwarding_surface mice_frame_forwarding_surface;
typedef struct mice_frame_forwarding_event { int kind; char text[MICE_FRAME_FORWARDING_TEXT_CAPACITY]; } mice_frame_forwarding_event;
mice_frame_forwarding_client* mice_frame_forwarding_connect(const char* tx, char* error, size_t error_size);
typedef struct mice_frame_forwarding_connect_options {
  void* device;
  uint32_t timeout_ms;
  void* cancellation_context;
  int (*cancelled)(void*);
} mice_frame_forwarding_connect_options;
mice_frame_forwarding_client* mice_frame_forwarding_connect_with_options(const char* tx,
  const mice_frame_forwarding_connect_options* options, char* error, size_t error_size);
mice_frame_forwarding_surface* mice_frame_forwarding_acquire(mice_frame_forwarding_client* client, uint32_t width, uint32_t height);
int mice_frame_forwarding_write_bgra(mice_frame_forwarding_surface* surface, const void* pixels, size_t stride);
int mice_frame_forwarding_submit(mice_frame_forwarding_client* client, mice_frame_forwarding_surface* surface, uint64_t frame_id, const char* metadata_json);
int mice_frame_forwarding_trim(mice_frame_forwarding_client* client);
int mice_frame_forwarding_poll(mice_frame_forwarding_client* client, uint32_t timeout_ms, mice_frame_forwarding_event* event);
int mice_frame_forwarding_send(mice_frame_forwarding_client* client, const char* json);
void mice_frame_forwarding_close(mice_frame_forwarding_client* client);
