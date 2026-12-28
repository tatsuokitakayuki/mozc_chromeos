// Single-threaded WebAssembly compatibility shim for Mozc's base/thread.h.
// Avoids Emscripten pthreads / SharedArrayBuffer requirements in MV3 Service Workers
// by executing Thread, BackgroundFuture, and TaskManager tasks synchronously.

#ifndef MOZC_BASE_THREAD_H_
#define MOZC_BASE_THREAD_H_

#include <atomic>
#include <cstdint>
#include <functional>
#include <memory>
#include <optional>
#include <utility>

#include "absl/base/thread_annotations.h"
#include "absl/log/check.h"

namespace mozc {

class Thread {
 public:
  Thread() noexcept = default;

  template <class Function, class... Args>
  explicit Thread(Function&& f, Args&&... args) {
    std::invoke(std::forward<Function>(f), std::forward<Args>(args)...);
  }

  ~Thread() = default;

  Thread(const Thread&) = delete;
  Thread& operator=(const Thread&) = delete;

  Thread(Thread&&) noexcept = default;
  Thread& operator=(Thread&&) noexcept = default;

  bool Joinable() const noexcept { return false; }

  void Join() {}
};

template <class R>
class BackgroundFuture {
 public:
  template <class F, class... Args>
  explicit BackgroundFuture(F&& f, Args&&... args)
      : value_(std::invoke(std::forward<F>(f), std::forward<Args>(args)...)) {}

  BackgroundFuture(const BackgroundFuture&) = delete;
  BackgroundFuture& operator=(const BackgroundFuture&) = delete;

  BackgroundFuture(BackgroundFuture&&) = default;
  BackgroundFuture& operator=(BackgroundFuture&&) = default;

  ~BackgroundFuture() = default;

  const R& Get() const& {
    CHECK(value_.has_value());
    return *value_;
  }

  R Get() && {
    CHECK(value_.has_value());
    R r = *std::move(value_);
    value_.reset();
    return r;
  }

  bool Ready() const noexcept { return value_.has_value(); }

  void Wait() const {}

 private:
  std::optional<R> value_;
};

template <>
class BackgroundFuture<void> {
 public:
  template <class F, class... Args>
  explicit BackgroundFuture(F&& f, Args&&... args) : ready_(true) {
    std::invoke(std::forward<F>(f), std::forward<Args>(args)...);
  }

  BackgroundFuture(const BackgroundFuture&) = delete;
  BackgroundFuture& operator=(const BackgroundFuture&) = delete;

  BackgroundFuture(BackgroundFuture&&) = default;
  BackgroundFuture& operator=(BackgroundFuture&&) = default;

  ~BackgroundFuture() = default;

  bool Ready() const noexcept { return ready_; }

  void Wait() const {}

 private:
  bool ready_ = false;
};

class TaskManager {
 public:
  template <class F>
  void Schedule(F&& f) {
    std::invoke(std::forward<F>(f));
  }

  bool IsRunning() const { return false; }

  void Wait() {}
};

template <typename T>
class AtomicSharedPtr {
 public:
  AtomicSharedPtr() = default;
  ~AtomicSharedPtr() = default;
  explicit AtomicSharedPtr(std::shared_ptr<T> ptr) : ptr_(std::move(ptr)) {}
  AtomicSharedPtr(const AtomicSharedPtr&) = delete;
  AtomicSharedPtr& operator=(const AtomicSharedPtr&) = delete;

  std::shared_ptr<T> load() const { return ptr_; }

  void store(std::shared_ptr<T> ptr) { ptr_ = std::move(ptr); }

 private:
  std::shared_ptr<T> ptr_;
};

template <class T>
class CopyableAtomic : public std::atomic<T> {
 public:
  CopyableAtomic() = default;
  explicit CopyableAtomic(T val) : std::atomic<T>(val) {}
  CopyableAtomic(const CopyableAtomic<T>& other) {
    std::atomic<T>::store(other.load(std::memory_order_relaxed),
                          std::memory_order_relaxed);
  }
  CopyableAtomic& operator=(const CopyableAtomic<T>& other) {
    std::atomic<T>::store(other.load(std::memory_order_relaxed),
                          std::memory_order_relaxed);
    return *this;
  }
  CopyableAtomic& operator=(T val) {
    std::atomic<T>::store(val, std::memory_order_relaxed);
    return *this;
  }
};

class ABSL_LOCKABLE RecursiveMutex {
 public:
  ~RecursiveMutex() { DCHECK_EQ(recursion_depth_, 0); }

  void lock() ABSL_EXCLUSIVE_LOCK_FUNCTION() { ++recursion_depth_; }

  void unlock() ABSL_UNLOCK_FUNCTION() {
    DCHECK_GT(recursion_depth_, 0);
    --recursion_depth_;
  }

  bool owns_lock() const { return recursion_depth_ > 0; }

 private:
  int recursion_depth_ = 0;
};

}  // namespace mozc

#endif  // MOZC_BASE_THREAD_H_
