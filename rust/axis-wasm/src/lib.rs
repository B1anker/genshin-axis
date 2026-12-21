//! Minimal wasm ABI for the Rust prototype: the JS host allocates the input
//! buffers, calls `axis_run`, then reads the JSON result out of linear memory.
#![allow(static_mut_refs)]

use std::alloc::{alloc, dealloc, Layout};

static mut RESULT: Vec<u8> = Vec::new();

#[no_mangle]
pub extern "C" fn axis_alloc(len: usize) -> *mut u8 {
    unsafe {
        let layout = Layout::from_size_align(len.max(1), 1).unwrap();
        alloc(layout)
    }
}

#[no_mangle]
pub extern "C" fn axis_free(ptr: *mut u8, len: usize) {
    unsafe {
        let layout = Layout::from_size_align(len.max(1), 1).unwrap();
        dealloc(ptr, layout);
    }
}

#[no_mangle]
pub extern "C" fn axis_run(
    mode_ptr: *const u8,
    mode_len: usize,
    cfg_ptr: *const u8,
    cfg_len: usize,
    seed: u64,
) -> i32 {
    let mode = unsafe { std::slice::from_raw_parts(mode_ptr, mode_len) };
    let cfg = unsafe { std::slice::from_raw_parts(cfg_ptr, cfg_len) };
    let mode = match std::str::from_utf8(mode) {
        Ok(m) => m,
        Err(_) => return 2,
    };
    let cfg = match std::str::from_utf8(cfg) {
        Ok(c) => c,
        Err(_) => return 2,
    };
    match axis_kits::api::run_mode(mode, cfg, seed) {
        Ok(s) => {
            unsafe {
                RESULT = s.into_bytes();
            }
            0
        }
        Err(e) => {
            unsafe {
                RESULT = e.into_bytes();
            }
            1
        }
    }
}

#[no_mangle]
pub extern "C" fn axis_result_ptr() -> *const u8 {
    unsafe { RESULT.as_ptr() }
}

#[no_mangle]
pub extern "C" fn axis_result_len() -> usize {
    unsafe { RESULT.len() }
}

#[no_mangle]
pub extern "C" fn axis_result_free() {
    unsafe {
        RESULT = Vec::new();
    }
}
