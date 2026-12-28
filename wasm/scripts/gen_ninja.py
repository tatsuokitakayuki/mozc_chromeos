#!/usr/bin/env python3
"""Generates a Ninja build file to compile Mozc's conversion core to WebAssembly.

Reads `bazel aquery --output=jsonproto` output from a host Linux Mozc build so
that all generated headers, protobuf sources, Abseil/Protobuf runtime sources,
and include paths stay strictly synchronized with the pinned Mozc commit.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shlex
from pathlib import Path


def ninja_escape(value: str) -> str:
    return value.replace("$", "$$").replace(" ", "$ ").replace(":", "$:")


def resolve_path(execroot: Path, raw_path: str) -> str:
    if os.path.isabs(raw_path):
        return raw_path
    return str((execroot / raw_path).resolve())


def extract_compile_flags(args: list[str], execroot: Path, is_external: bool, is_c: bool) -> list[str]:
    flags: list[str] = []
    i = 0
    while i < len(args):
        arg = args[i]
        if arg in ("-iquote", "-I", "-isystem"):
            if i + 1 < len(args):
                inc_path = args[i + 1]
                # Skip host system include directories when cross-compiling with Emscripten.
                if not inc_path.startswith("/usr/"):
                    resolved = resolve_path(execroot, inc_path)
                    flags.extend([arg, resolved])
                i += 2
                continue
        elif arg.startswith("-I") and len(arg) > 2:
            inc_path = arg[2:]
            if not inc_path.startswith("/usr/"):
                flags.append("-I" + resolve_path(execroot, inc_path))
            i += 1
            continue
        elif arg.startswith("-isystem") and len(arg) > 8:
            inc_path = arg[8:]
            if not inc_path.startswith("/usr/"):
                flags.append("-isystem" + resolve_path(execroot, inc_path))
            i += 1
            continue
        elif arg.startswith("-D"):
            # Skip glibc fortify macro and redacted date/time macros that emcc handles cleanly.
            if not arg.startswith("-D_FORTIFY_SOURCE"):
                flags.append(arg)
            i += 1
            continue
        i += 1

    # Ensure deterministic release flags suitable for Emscripten single-threaded Wasm.
    base_flags = [
        "-O2",
        "-ffunction-sections",
        "-fdata-sections",
        "-funsigned-char",
    ]
    if is_c:
        base_flags.append("-DZ_HAVE_UNISTD_H")
    else:
        base_flags.extend([
            "-std=c++20",
            "-Wno-sign-compare",
            "-Wno-char-subscripts",
            "-Wno-deprecated-declarations",
            "-Wno-deprecated-attributes",
        ])
    if is_external or is_c:
        base_flags.append("-w")

    return base_flags + flags


def collect_wrapper_includes(entries: list[tuple[str, list[str]]], execroot: Path) -> list[str]:
    """Collects include paths and Mozc defines needed to compile wasm/cpp/mozc_wasm.cc."""
    seen: set[tuple[str, str]] = set()
    flags: list[str] = [
        "-O2",
        "-std=c++20",
        "-ffunction-sections",
        "-fdata-sections",
        "-funsigned-char",
        "-DMOZC_BUILD",
        "-DNDEBUG",
        "-DABSL_MIN_LOG_LEVEL=100",
        "-Wno-deprecated-declarations",
        "-Wno-deprecated-attributes",
        "-Wno-nullability-completeness",
    ]
    for src, args in entries:
        if src.startswith("external/"):
            continue
        i = 0
        while i < len(args):
            arg = args[i]
            if arg in ("-iquote", "-I", "-isystem") and i + 1 < len(args):
                inc = args[i + 1]
                if not inc.startswith("/usr/"):
                    resolved = resolve_path(execroot, inc)
                    key = (arg, resolved)
                    if key not in seen:
                        seen.add(key)
                        flags.extend([arg, resolved])
                i += 2
                continue
            if arg.startswith("-I") and len(arg) > 2:
                inc = arg[2:]
                if not inc.startswith("/usr/"):
                    resolved = resolve_path(execroot, inc)
                    key = ("-I", resolved)
                    if key not in seen:
                        seen.add(key)
                        flags.append("-I" + resolved)
                i += 1
                continue
            if arg.startswith("-isystem") and len(arg) > 8:
                inc = arg[8:]
                if not inc.startswith("/usr/"):
                    resolved = resolve_path(execroot, inc)
                    key = ("-isystem", resolved)
                    if key not in seen:
                        seen.add(key)
                        flags.append("-isystem" + resolved)
                i += 1
                continue
            i += 1
    return flags


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--aquery", required=True, type=Path)
    parser.add_argument("--execroot", required=True, type=Path)
    parser.add_argument("--shim-dir", required=True, type=Path)
    parser.add_argument("--wrapper", required=True, type=Path)
    parser.add_argument("--build-dir", required=True, type=Path)
    parser.add_argument("--dist-dir", required=True, type=Path)
    args = parser.parse_args()

    with args.aquery.open("r", encoding="utf-8") as f:
        data = json.load(f)

    # Keep only non-exec (target) CppCompile actions, deduplicating .pic.o vs .o by source path.
    target_cfg_ids = {
        c["id"]
        for c in data.get("configuration", [])
        if "exec" not in c.get("mnemonic", "")
    }

    seen_srcs: dict[str, list[str]] = {}
    for action in data.get("actions", []):
        if target_cfg_ids and action.get("configurationId") not in target_cfg_ids:
            continue
        cmd = action.get("arguments", [])
        if "-c" not in cmd:
            continue
        src_idx = cmd.index("-c") + 1
        if src_idx >= len(cmd):
            continue
        src = cmd[src_idx]
        if src in seen_srcs:
            continue
        seen_srcs[src] = cmd

    entries = sorted(seen_srcs.items(), key=lambda kv: kv[0])
    if not entries:
        raise RuntimeError("No CppCompile actions found in Bazel aquery output")

    build_dir = args.build_dir.resolve()
    obj_dir = build_dir / "obj"
    dist_dir = args.dist_dir.resolve()
    execroot = args.execroot.resolve()
    shim_dir = args.shim_dir.resolve()
    wrapper_src = args.wrapper.resolve()

    obj_dir.mkdir(parents=True, exist_ok=True)
    dist_dir.mkdir(parents=True, exist_ok=True)

    exported_functions = [
        "_mozc_alloc",
        "_mozc_free",
        "_mozc_last_error",
        "_mozc_dispose",
        "_mozc_init_take",
        "_mozc_convert",
        "_mozc_predict",
    ]
    exported_runtime_methods = [
        "HEAPU8",
        "UTF8ToString",
        "stringToUTF8",
        "lengthBytesUTF8",
    ]

    link_flags = [
        "-O2",
        "-Wl,--gc-sections",
        "-sMODULARIZE=1",
        "-sEXPORT_ES6=1",
        "-sEXPORT_NAME=createMozcModule",
        "-sENVIRONMENT=worker,node",
        "-sALLOW_MEMORY_GROWTH=1",
        "-sDYNAMIC_EXECUTION=0",
        f"-sEXPORTED_FUNCTIONS={json.dumps(exported_functions)}",
        f"-sEXPORTED_RUNTIME_METHODS={json.dumps(exported_runtime_methods)}",
    ]

    out_js = dist_dir / "mozc_core.js"
    out_wasm = dist_dir / "mozc_core.wasm"

    lines: list[str] = [
        "ninja_required_version = 1.5",
        "",
        "rule cxx",
        "  command = em++ $flags -MD -MF $out.d -c $in -o $out",
        "  depfile = $out.d",
        "  deps = gcc",
        "  description = EM++ $in",
        "",
        "rule cc",
        "  command = emcc $flags -MD -MF $out.d -c $in -o $out",
        "  depfile = $out.d",
        "  deps = gcc",
        "  description = EMCC $in",
        "",
        "rule link",
        f"  command = em++ @$out.rsp {shlex.join(link_flags)} -o $out",
        "  rspfile = $out.rsp",
        "  rspfile_content = $in",
        "  description = LINK $out",
        "",
    ]

    obj_paths: list[Path] = []
    shim_inc = ["-iquote", str(shim_dir)]

    for src, cmd in entries:
        abs_src = resolve_path(execroot, src)
        is_c = src.endswith(".c")
        is_external = src.startswith("external/") or "/external/" in src
        flags = shim_inc + extract_compile_flags(cmd, execroot, is_external, is_c)

        digest = hashlib.sha1(src.encode("utf-8")).hexdigest()[:12]
        stem = Path(src).stem
        obj = obj_dir / f"{stem}_{digest}.o"
        obj_paths.append(obj)

        rule = "cc" if is_c else "cxx"
        lines.append(f"build {ninja_escape(str(obj))}: {rule} {ninja_escape(abs_src)}")
        lines.append(f"  flags = {shlex.join(flags)}")

    # Compile minimal C++ wrapper.
    wrapper_flags = shim_inc + collect_wrapper_includes(entries, execroot)
    wrapper_obj = obj_dir / "mozc_wasm_wrapper.o"
    obj_paths.append(wrapper_obj)
    lines.append(f"build {ninja_escape(str(wrapper_obj))}: cxx {ninja_escape(str(wrapper_src))}")
    lines.append(f"  flags = {shlex.join(wrapper_flags)}")
    lines.append("")

    escaped_objs = " ".join(ninja_escape(str(p)) for p in obj_paths)
    lines.append(
        f"build {ninja_escape(str(out_js))} | {ninja_escape(str(out_wasm))}: link {escaped_objs}"
    )
    lines.append(f"default {ninja_escape(str(out_js))}")
    lines.append("")

    ninja_file = build_dir / "build.ninja"
    ninja_file.write_text("\n".join(lines), encoding="utf-8")
    print(f"Generated {ninja_file} with {len(obj_paths)} object files ({len(entries)} Mozc/deps + 1 wrapper)")


if __name__ == "__main__":
    main()
