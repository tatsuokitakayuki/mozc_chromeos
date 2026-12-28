#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <unordered_set>
#include <utility>
#include <vector>

#include <emscripten/emscripten.h>

#include "absl/status/statusor.h"
#include "absl/strings/string_view.h"
#include "composer/composer.h"
#include "config/config_handler.h"
#include "converter/converter.h"
#include "converter/converter_interface.h"
#include "converter/immutable_converter.h"
#include "converter/immutable_converter_interface.h"
#include "converter/segments.h"
#include "data_manager/data_manager.h"
#include "engine/modules.h"
#include "prediction/predictor.h"
#include "protocol/commands.pb.h"
#include "protocol/config.pb.h"
#include "request/conversion_request.h"
#include "rewriter/rewriter.h"
#include "rewriter/rewriter_interface.h"

namespace {

struct MallocDeleter {
  void operator()(uint8_t* p) const noexcept { std::free(p); }
};

struct MozcState {
  // dict_buffer MUST be declared before converter so that converter is
  // destroyed before dict_buffer is freed.
  std::unique_ptr<uint8_t, MallocDeleter> dict_buffer;
  size_t dict_size = 0;
  std::unique_ptr<mozc::converter::Converter> converter;
};

std::unique_ptr<MozcState> g_state;
std::string g_last_error;

void AppendJsonEscaped(std::string& out, absl::string_view text) {
  out.push_back('"');
  for (unsigned char c : text) {
    switch (c) {
      case '"':
        out.append("\\\"");
        break;
      case '\\':
        out.append("\\\\");
        break;
      case '\b':
        out.append("\\b");
        break;
      case '\f':
        out.append("\\f");
        break;
      case '\n':
        out.append("\\n");
        break;
      case '\r':
        out.append("\\r");
        break;
      case '\t':
        out.append("\\t");
        break;
      default:
        if (c < 0x20) {
          char buf[7];
          std::snprintf(buf, sizeof(buf), "\\u%04x", static_cast<unsigned>(c));
          out.append(buf);
        } else {
          out.push_back(static_cast<char>(c));
        }
        break;
    }
  }
  out.push_back('"');
}

char* AllocCString(const std::string& s) {
  char* buf = static_cast<char*>(std::malloc(s.size() + 1));
  if (!buf) {
    return nullptr;
  }
  std::memcpy(buf, s.data(), s.size());
  buf[s.size()] = '\0';
  return buf;
}

}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE
void* mozc_alloc(size_t size) {
  return std::malloc(size == 0 ? 1 : size);
}

EMSCRIPTEN_KEEPALIVE
void mozc_free(void* ptr) {
  std::free(ptr);
}

EMSCRIPTEN_KEEPALIVE
const char* mozc_last_error() {
  return g_last_error.c_str();
}

EMSCRIPTEN_KEEPALIVE
void mozc_dispose() {
  g_state.reset();
  g_last_error.clear();
}

// Takes ownership of `data` (which must have been allocated via mozc_alloc)
// so that large mozc.data images are never duplicated in Wasm memory.
EMSCRIPTEN_KEEPALIVE
int mozc_init_take(uint8_t* data, size_t size) {
  g_state.reset();
  g_last_error.clear();

  std::unique_ptr<uint8_t, MallocDeleter> owned_data(data);
  if (!owned_data || size == 0) {
    g_last_error = "Empty dictionary buffer";
    return 1;
  }

  absl::string_view array(reinterpret_cast<const char*>(owned_data.get()),
                          size);
  absl::string_view magic = mozc::DataManager::GetDataSetMagicNumber("oss");
  auto dm_status = mozc::DataManager::CreateFromArray(array, magic);
  if (!dm_status.ok()) {
    g_last_error = std::string(dm_status.status().message());
    return 2;
  }

  auto modules_status = mozc::engine::Modules::Create(std::move(*dm_status));
  if (!modules_status.ok()) {
    g_last_error = std::string(modules_status.status().message());
    return 3;
  }

  auto immutable_converter_factory = [](const mozc::engine::Modules& modules) {
    return std::make_unique<mozc::ImmutableConverter>(modules);
  };
  auto predictor_factory =
      [](const mozc::engine::Modules& modules,
         const mozc::ConverterInterface& converter,
         const mozc::ImmutableConverterInterface& immutable_converter) {
        return std::make_unique<mozc::prediction::Predictor>(
            modules, converter, immutable_converter);
      };
  auto rewriter_factory = [](const mozc::engine::Modules& modules) {
    return std::make_unique<mozc::Rewriter>(modules);
  };

  auto state = std::make_unique<MozcState>();
  state->dict_buffer = std::move(owned_data);
  state->dict_size = size;
  state->converter = std::make_unique<mozc::converter::Converter>(
      std::move(*modules_status), immutable_converter_factory,
      predictor_factory, rewriter_factory);

  g_state = std::move(state);
  return 0;
}

EMSCRIPTEN_KEEPALIVE
char* mozc_convert(const char* reading_utf8) {
  if (!g_state || !g_state->converter || !reading_utf8 ||
      reading_utf8[0] == '\0') {
    return AllocCString("{\"segments\":[]}");
  }

  absl::string_view reading(reading_utf8);
  mozc::composer::Composer composer;
  composer.InsertCharacterPreedit(reading);

  mozc::ConversionRequest request =
      mozc::ConversionRequestBuilder()
          .SetComposer(composer)
          .SetKey(reading)
          .SetRequestType(mozc::ConversionRequest::CONVERSION)
          .Build();

  mozc::Segments segments;
  if (!g_state->converter->StartConversion(request, &segments)) {
    return AllocCString("{\"segments\":[]}");
  }

  std::string json;
  json.reserve(512);
  json.append("{\"segments\":[");

  const size_t seg_count = segments.conversion_segments_size();
  for (size_t i = 0; i < seg_count; ++i) {
    if (i > 0) {
      json.push_back(',');
    }
    const mozc::Segment& seg = segments.conversion_segment(i);
    json.append("{\"key\":");
    AppendJsonEscaped(json, seg.key());
    json.append(",\"candidates\":[");

    std::unordered_set<std::string> seen;
    bool first_cand = true;
    const size_t cand_count = seg.candidates_size();
    for (size_t j = 0; j < cand_count; ++j) {
      const std::string& val = seg.candidate(static_cast<int>(j)).value;
      if (val.empty() || !seen.insert(val).second) {
        continue;
      }
      if (!first_cand) {
        json.push_back(',');
      }
      AppendJsonEscaped(json, val);
      first_cand = false;
    }

    if (first_cand && !seg.key().empty()) {
      AppendJsonEscaped(json, seg.key());
    }

    json.append("]}");
  }

  json.append("]}");
  return AllocCString(json);
}

EMSCRIPTEN_KEEPALIVE
char* mozc_predict(const char* reading_utf8) {
  if (!g_state || !g_state->converter || !reading_utf8 ||
      reading_utf8[0] == '\0') {
    return AllocCString("{\"candidates\":[]}");
  }

  absl::string_view reading(reading_utf8);
  mozc::composer::Composer composer;
  composer.InsertCharacterPreedit(reading);

  mozc::ConversionRequest request =
      mozc::ConversionRequestBuilder()
          .SetComposer(composer)
          .SetKey(reading)
          .SetRequestType(mozc::ConversionRequest::PREDICTION)
          .Build();

  mozc::Segments segments;
  if (!g_state->converter->StartPrediction(request, &segments) ||
      segments.conversion_segments_size() == 0) {
    return AllocCString("{\"candidates\":[]}");
  }

  const mozc::Segment& seg = segments.conversion_segment(0);
  std::string json;
  json.reserve(512);
  json.append("{\"candidates\":[");

  std::unordered_set<std::string> seen;
  bool first_cand = true;
  const size_t max_cands = 20;
  size_t emitted = 0;
  for (size_t j = 0; j < seg.candidates_size() && emitted < max_cands; ++j) {
    const std::string& val = seg.candidate(static_cast<int>(j)).value;
    if (val.empty() || !seen.insert(val).second) {
      continue;
    }
    if (!first_cand) {
      json.push_back(',');
    }
    AppendJsonEscaped(json, val);
    first_cand = false;
    ++emitted;
  }

  json.append("]}");
  return AllocCString(json);
}

}  // extern "C"
