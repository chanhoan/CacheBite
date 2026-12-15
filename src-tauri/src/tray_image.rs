//! macOS menu-bar tray image composer (Minimal style, decision D2).
//!
//! Draws `[Bite]  42%  23%` into a single 2x Retina template image (`18 pt`
//! tall = `36 px`) using macOS's native CoreText + CoreGraphics frameworks so
//! the primary number uses the system menu-bar font (SF Pro) at full alpha and
//! the optional `Tray extra` sits smaller and softer beside it. Because the
//! image is a black-only alpha template, macOS adapts it automatically to both
//! light and dark menu bars across wallpapers and displays.
//!
//! Layout math and Bite alpha-mask compositing live in pure cross-platform Rust
//! so they stay unit-tested on Windows, Linux, and macOS alike.

use tauri::image::Image;

/// Standard macOS menu-bar icon height in logical points (`tray-icon` scales
/// custom images proportionally to this height).
const CANVAS_HEIGHT_PT: u32 = 18;
/// Backing scale factor for crisp Retina rendering.
const SCALE: u32 = 2;
/// Bite icon size in logical points (`16×16 pt` centered in `18 pt`).
const ICON_SIZE_PT: u32 = 16;
const PAD_X_PT: u32 = 1;
const GAP_ICON_TEXT_PT: u32 = 4;
const GAP_MAIN_EXTRA_PT: u32 = 4;

#[cfg(target_os = "macos")]
const MAIN_FONT_PT: f64 = 13.0;
#[cfg(target_os = "macos")]
const EXTRA_FONT_PT: f64 = 10.5;
#[cfg(target_os = "macos")]
const MAIN_ALPHA: f64 = 1.0;
#[cfg(target_os = "macos")]
const EXTRA_ALPHA: f64 = 0.58;

/// Horizontal placement (in logical points) of each element inside the
/// menu-bar template image.
#[derive(Clone, Copy, Debug, PartialEq)]
struct MenuBarLayout {
    width_pt: u32,
    height_pt: u32,
    icon_x_pt: u32,
    icon_y_pt: u32,
    main_x_pt: Option<f64>,
    extra_x_pt: Option<f64>,
}

/// Computes the compact logical layout for `[Bite]`, optional `main` width,
/// and optional `extra` width.
fn compute_layout(main_width_pt: Option<f64>, extra_width_pt: Option<f64>) -> MenuBarLayout {
    let icon_y_pt = (CANVAS_HEIGHT_PT - ICON_SIZE_PT) / 2;
    let main_w = main_width_pt.filter(|w| w.is_finite() && *w > 0.0);
    let extra_w = extra_width_pt.filter(|w| w.is_finite() && *w > 0.0);
    if main_w.is_none() && extra_w.is_none() {
        return MenuBarLayout {
            width_pt: CANVAS_HEIGHT_PT,
            height_pt: CANVAS_HEIGHT_PT,
            icon_x_pt: (CANVAS_HEIGHT_PT - ICON_SIZE_PT) / 2,
            icon_y_pt,
            main_x_pt: None,
            extra_x_pt: None,
        };
    }
    let icon_x_pt = PAD_X_PT;
    let mut cursor = f64::from(icon_x_pt + ICON_SIZE_PT + GAP_ICON_TEXT_PT);
    let main_x_pt = main_w.map(|w| {
        let x = cursor;
        cursor += w;
        x
    });
    let extra_x_pt = extra_w.map(|w| {
        if main_x_pt.is_some() {
            cursor += f64::from(GAP_MAIN_EXTRA_PT);
        }
        let x = cursor;
        cursor += w;
        x
    });
    let width_pt = (cursor + f64::from(PAD_X_PT))
        .ceil()
        .max(f64::from(CANVAS_HEIGHT_PT)) as u32;
    MenuBarLayout {
        width_pt,
        height_pt: CANVAS_HEIGHT_PT,
        icon_x_pt,
        icon_y_pt,
        main_x_pt,
        extra_x_pt,
    }
}

struct Canvas<'a> {
    rgba: &'a mut [u8],
    width: u32,
    height: u32,
}

struct IconSource<'a> {
    rgba: &'a [u8],
    width: u32,
    height: u32,
}

/// Composites a source Bite RGBA icon onto a black-only template canvas at
/// `(dst_x, dst_y)` scaled bilinearly to `dst_size × dst_size` pixels.
///
/// Only the source alpha channel is copied (RGB stays `0`), matching macOS
/// template-image semantics and Windows `TaskbarIsland`'s monochrome silhouette.
fn blit_template_icon(
    canvas: &mut Canvas<'_>,
    src: IconSource<'_>,
    dst_x: u32,
    dst_y: u32,
    dst_size: u32,
) {
    if src.width == 0 || src.height == 0 || dst_size == 0 {
        return;
    }
    let sample_alpha = |x: u32, y: u32| -> f64 {
        let cx = x.min(src.width - 1);
        let cy = y.min(src.height - 1);
        let idx = ((cy * src.width + cx) * 4 + 3) as usize;
        f64::from(*src.rgba.get(idx).unwrap_or(&0))
    };
    let scale_x = f64::from(src.width) / f64::from(dst_size);
    let scale_y = f64::from(src.height) / f64::from(dst_size);
    for dy in 0..dst_size {
        let py = dst_y + dy;
        if py >= canvas.height {
            continue;
        }
        let sy = (f64::from(dy) + 0.5) * scale_y - 0.5;
        let y0 = sy.floor().max(0.0) as u32;
        let y1 = (y0 + 1).min(src.height - 1);
        let fy = (sy - f64::from(y0)).clamp(0.0, 1.0);
        for dx in 0..dst_size {
            let px = dst_x + dx;
            if px >= canvas.width {
                continue;
            }
            let sx = (f64::from(dx) + 0.5) * scale_x - 0.5;
            let x0 = sx.floor().max(0.0) as u32;
            let x1 = (x0 + 1).min(src.width - 1);
            let fx = (sx - f64::from(x0)).clamp(0.0, 1.0);
            let top = sample_alpha(x0, y0) * (1.0 - fx) + sample_alpha(x1, y0) * fx;
            let bottom = sample_alpha(x0, y1) * (1.0 - fx) + sample_alpha(x1, y1) * fx;
            let src_a = (top * (1.0 - fy) + bottom * fy).round().clamp(0.0, 255.0) as u8;
            if src_a == 0 {
                continue;
            }
            let out_idx = ((py * canvas.width + px) * 4) as usize;
            if let Some(pixel) = canvas.rgba.get_mut(out_idx..out_idx + 4) {
                // Porter-Duff source-over on black-only alpha template pixels.
                let dst_a = u16::from(pixel[3]);
                let blended = u16::from(src_a) + ((dst_a * (255 - u16::from(src_a)) + 127) / 255);
                pixel[0] = 0;
                pixel[1] = 0;
                pixel[2] = 0;
                pixel[3] = blended.min(255) as u8;
            }
        }
    }
}

/// Renders a 2x Retina macOS menu-bar template image combining the given Bite
/// PNG frame with the main percentage and optional smaller secondary `extra`
/// percentage using CoreText (system SF Pro font).
#[cfg(target_os = "macos")]
pub fn render_macos_menu_bar_icon(
    icon_png: &[u8],
    title: &str,
    extra: &str,
) -> Option<Image<'static>> {
    let icon = Image::from_bytes(icon_png).ok()?;
    macos::render_with_core_text(icon.rgba(), icon.width(), icon.height(), title, extra)
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;
    use std::ptr;

    use tauri::image::Image;

    use super::{
        blit_template_icon, compute_layout, Canvas, IconSource, CANVAS_HEIGHT_PT, EXTRA_ALPHA,
        EXTRA_FONT_PT, ICON_SIZE_PT, MAIN_ALPHA, MAIN_FONT_PT, SCALE,
    };

    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
    const K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST: u32 = 1;
    const K_CT_FONT_UI_FONT_SYSTEM: u32 = 2;
    const K_CT_FONT_UI_FONT_MENU_ITEM: u32 = 12;

    #[repr(C)]
    struct OpaqueCallback {
        _private: [u8; 0],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGAffineTransform {
        a: f64,
        b: f64,
        c: f64,
        d: f64,
        tx: f64,
        ty: f64,
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: *const c_void;
        static kCFTypeDictionaryKeyCallBacks: OpaqueCallback;
        static kCFTypeDictionaryValueCallBacks: OpaqueCallback;

        fn CFRelease(cf: *const c_void);
        fn CFStringCreateWithBytes(
            allocator: *const c_void,
            bytes: *const u8,
            num_bytes: isize,
            encoding: u32,
            is_external_representation: u8,
        ) -> *const c_void;
        fn CFDictionaryCreate(
            allocator: *const c_void,
            keys: *const *const c_void,
            values: *const *const c_void,
            num_values: isize,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> *const c_void;
        fn CFAttributedStringCreate(
            allocator: *const c_void,
            string: *const c_void,
            attributes: *const c_void,
        ) -> *const c_void;
    }

    #[link(name = "CoreText", kind = "framework")]
    extern "C" {
        static kCTFontAttributeName: *const c_void;
        static kCTForegroundColorFromContextAttributeName: *const c_void;

        fn CTFontCreateUIFontForLanguage(
            ui_type: u32,
            size: f64,
            language: *const c_void,
        ) -> *const c_void;
        fn CTFontGetCapHeight(font: *const c_void) -> f64;
        fn CTLineCreateWithAttributedString(attr_string: *const c_void) -> *const c_void;
        fn CTLineGetTypographicBounds(
            line: *const c_void,
            ascent: *mut f64,
            descent: *mut f64,
            leading: *mut f64,
        ) -> f64;
        fn CTLineDraw(line: *const c_void, context: *mut c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGColorSpaceCreateDeviceRGB() -> *mut c_void;
        fn CGColorSpaceRelease(space: *mut c_void);
        fn CGBitmapContextCreate(
            data: *mut c_void,
            width: usize,
            height: usize,
            bits_per_component: usize,
            bytes_per_row: usize,
            space: *mut c_void,
            bitmap_info: u32,
        ) -> *mut c_void;
        fn CGContextRelease(context: *mut c_void);
        fn CGContextScaleCTM(context: *mut c_void, sx: f64, sy: f64);
        fn CGContextSetAllowsAntialiasing(context: *mut c_void, allows_antialiasing: bool);
        fn CGContextSetShouldAntialias(context: *mut c_void, should_antialias: bool);
        fn CGContextSetShouldSmoothFonts(context: *mut c_void, should_smooth_fonts: bool);
        fn CGContextSetRGBFillColor(context: *mut c_void, r: f64, g: f64, b: f64, a: f64);
        fn CGContextSetTextMatrix(context: *mut c_void, transform: CGAffineTransform);
        fn CGContextSetTextPosition(context: *mut c_void, x: f64, y: f64);
    }

    /// RAII wrapper for CoreFoundation / CoreText owned references.
    struct CfGuard(*const c_void);

    impl CfGuard {
        fn new(ptr: *const c_void) -> Option<Self> {
            (!ptr.is_null()).then_some(Self(ptr))
        }

        fn as_ptr(&self) -> *const c_void {
            self.0
        }
    }

    impl Drop for CfGuard {
        fn drop(&mut self) {
            // SAFETY: every non-null handle stored in `CfGuard` follows Core
            // Foundation's Create Rule and is released once on drop.
            unsafe { CFRelease(self.0) };
        }
    }

    struct MeasuredLine {
        line: CfGuard,
        width_pt: f64,
        cap_height_pt: f64,
    }

    fn build_line(text: &str, ui_font_type: u32, size_pt: f64) -> Option<MeasuredLine> {
        if text.is_empty() {
            return None;
        }
        // SAFETY: All CF/CT handles are null-checked and wrapped in `CfGuard`
        // immediately after creation, and `bytes` stays live across the call.
        unsafe {
            let font = CfGuard::new(CTFontCreateUIFontForLanguage(
                ui_font_type,
                size_pt,
                ptr::null(),
            ))?;
            let cap_height_pt = CTFontGetCapHeight(font.as_ptr());
            let cf_str = CfGuard::new(CFStringCreateWithBytes(
                ptr::null(),
                text.as_ptr(),
                text.len() as isize,
                K_CF_STRING_ENCODING_UTF8,
                0,
            ))?;
            let keys = [
                kCTFontAttributeName,
                kCTForegroundColorFromContextAttributeName,
            ];
            let values = [font.as_ptr(), kCFBooleanTrue];
            let attrs = CfGuard::new(CFDictionaryCreate(
                ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                keys.len() as isize,
                ptr::addr_of!(kCFTypeDictionaryKeyCallBacks).cast::<c_void>(),
                ptr::addr_of!(kCFTypeDictionaryValueCallBacks).cast::<c_void>(),
            ))?;
            let attr_str = CfGuard::new(CFAttributedStringCreate(
                ptr::null(),
                cf_str.as_ptr(),
                attrs.as_ptr(),
            ))?;
            let line = CfGuard::new(CTLineCreateWithAttributedString(attr_str.as_ptr()))?;
            let mut ascent = 0.0;
            let mut descent = 0.0;
            let mut leading = 0.0;
            let width_pt =
                CTLineGetTypographicBounds(line.as_ptr(), &mut ascent, &mut descent, &mut leading);
            Some(MeasuredLine {
                line,
                width_pt: width_pt.max(0.0),
                cap_height_pt: if cap_height_pt.is_finite() && cap_height_pt > 0.0 {
                    cap_height_pt
                } else {
                    ascent.max(1.0)
                },
            })
        }
    }

    pub(super) fn render_with_core_text(
        icon_rgba: &[u8],
        icon_w: u32,
        icon_h: u32,
        title: &str,
        extra: &str,
    ) -> Option<Image<'static>> {
        let main_line = build_line(title, K_CT_FONT_UI_FONT_MENU_ITEM, MAIN_FONT_PT);
        let extra_line = build_line(extra, K_CT_FONT_UI_FONT_SYSTEM, EXTRA_FONT_PT);
        let layout = compute_layout(
            main_line.as_ref().map(|line| line.width_pt),
            extra_line.as_ref().map(|line| line.width_pt),
        );
        let width_px = layout.width_pt * SCALE;
        let height_px = layout.height_pt * SCALE;
        let mut rgba = vec![0u8; (width_px * height_px * 4) as usize];

        if main_line.is_some() || extra_line.is_some() {
            // SAFETY: `rgba` is backed by a live `Vec<u8>` of exact size
            // `width_px * height_px * 4`, and `ctx`/`space` are released before
            // `rgba` is read or moved.
            unsafe {
                let space = CGColorSpaceCreateDeviceRGB();
                if space.is_null() {
                    return None;
                }
                let ctx = CGBitmapContextCreate(
                    rgba.as_mut_ptr().cast::<c_void>(),
                    width_px as usize,
                    height_px as usize,
                    8,
                    (width_px * 4) as usize,
                    space,
                    K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST,
                );
                CGColorSpaceRelease(space);
                if ctx.is_null() {
                    return None;
                }
                CGContextScaleCTM(ctx, f64::from(SCALE), f64::from(SCALE));
                CGContextSetAllowsAntialiasing(ctx, true);
                CGContextSetShouldAntialias(ctx, true);
                // Grayscale antialiasing keeps template masks crisp on transparent
                // backgrounds without subpixel colour fringes.
                CGContextSetShouldSmoothFonts(ctx, false);
                CGContextSetTextMatrix(
                    ctx,
                    CGAffineTransform {
                        a: 1.0,
                        b: 0.0,
                        c: 0.0,
                        d: 1.0,
                        tx: 0.0,
                        ty: 0.0,
                    },
                );
                let canvas_h = f64::from(CANVAS_HEIGHT_PT);
                if let (Some(line), Some(x)) = (main_line.as_ref(), layout.main_x_pt) {
                    let y = ((canvas_h - line.cap_height_pt) / 2.0).max(0.0);
                    CGContextSetRGBFillColor(ctx, 0.0, 0.0, 0.0, MAIN_ALPHA);
                    CGContextSetTextPosition(ctx, x, y);
                    CTLineDraw(line.line.as_ptr(), ctx);
                }
                if let (Some(line), Some(x)) = (extra_line.as_ref(), layout.extra_x_pt) {
                    let y = ((canvas_h - line.cap_height_pt) / 2.0).max(0.0);
                    CGContextSetRGBFillColor(ctx, 0.0, 0.0, 0.0, EXTRA_ALPHA);
                    CGContextSetTextPosition(ctx, x, y);
                    CTLineDraw(line.line.as_ptr(), ctx);
                }
                CGContextRelease(ctx);
            }
        }

        blit_template_icon(
            &mut Canvas {
                rgba: &mut rgba,
                width: width_px,
                height: height_px,
            },
            IconSource {
                rgba: icon_rgba,
                width: icon_w,
                height: icon_h,
            },
            layout.icon_x_pt * SCALE,
            layout.icon_y_pt * SCALE,
            ICON_SIZE_PT * SCALE,
        );

        Some(Image::new_owned(rgba, width_px, height_px))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_ICON: &[u8] = include_bytes!("../icons/tray-bite-16.png");

    #[test]
    fn menu_bar_layout_stays_square_for_icon_only_and_expands_for_numbers() {
        let icon_only = compute_layout(None, None);
        assert_eq!(icon_only.width_pt, CANVAS_HEIGHT_PT);
        assert_eq!(icon_only.height_pt, CANVAS_HEIGHT_PT);
        assert_eq!(icon_only.main_x_pt, None);
        assert_eq!(icon_only.extra_x_pt, None);

        let main_only = compute_layout(Some(28.4), None);
        assert!(main_only.width_pt > icon_only.width_pt);
        assert_eq!(main_only.main_x_pt, Some(21.0));
        assert_eq!(main_only.extra_x_pt, None);

        let with_extra = compute_layout(Some(28.4), Some(21.2));
        assert!(with_extra.width_pt > main_only.width_pt);
        assert_eq!(with_extra.main_x_pt, Some(21.0));
        assert_eq!(with_extra.extra_x_pt, Some(53.4));
    }

    #[test]
    fn template_icon_blit_writes_black_alpha_only_mask_at_2x_scale() {
        let icon = Image::from_bytes(TEST_ICON).expect("bundled icon decodes");
        let w = CANVAS_HEIGHT_PT * SCALE;
        let h = CANVAS_HEIGHT_PT * SCALE;
        let mut canvas = vec![0u8; (w * h * 4) as usize];
        blit_template_icon(
            &mut Canvas {
                rgba: &mut canvas,
                width: w,
                height: h,
            },
            IconSource {
                rgba: icon.rgba(),
                width: icon.width(),
                height: icon.height(),
            },
            2,
            2,
            ICON_SIZE_PT * SCALE,
        );
        let non_zero_alpha = canvas.chunks_exact(4).filter(|px| px[3] > 0).count();
        assert!(non_zero_alpha > 100);
        // Template image pixels must keep RGB at 0 so macOS tints cleanly by alpha.
        assert!(canvas
            .chunks_exact(4)
            .all(|px| px[0] == 0 && px[1] == 0 && px[2] == 0));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn core_text_renders_retina_template_with_distinct_main_and_extra_alpha() {
        let icon_only = render_macos_menu_bar_icon(TEST_ICON, "", "").expect("icon-only renders");
        let main_only =
            render_macos_menu_bar_icon(TEST_ICON, "42%", "").expect("main-only renders");
        let with_extra =
            render_macos_menu_bar_icon(TEST_ICON, "42%", "23%").expect("main+extra renders");

        assert_eq!(icon_only.height(), CANVAS_HEIGHT_PT * SCALE);
        assert_eq!(main_only.height(), CANVAS_HEIGHT_PT * SCALE);
        assert_eq!(with_extra.height(), CANVAS_HEIGHT_PT * SCALE);
        assert!(main_only.width() > icon_only.width());
        assert!(with_extra.width() > main_only.width());

        // Every pixel is pure-black template RGBA.
        assert!(with_extra
            .rgba()
            .chunks_exact(4)
            .all(|px| px[0] == 0 && px[1] == 0 && px[2] == 0));

        // The extra region (past main_only's right padding) contains softer
        // secondary-alpha glyph pixels and stays below full opacity.
        let extra_start_x = main_only.width();
        let w = with_extra.width();
        let mut extra_max_alpha = 0u8;
        for y in 0..with_extra.height() {
            for x in extra_start_x..w {
                let a = with_extra.rgba()[((y * w + x) * 4 + 3) as usize];
                extra_max_alpha = extra_max_alpha.max(a);
            }
        }
        assert!(
            extra_max_alpha >= 60 && extra_max_alpha <= 170,
            "expected softer secondary alpha in extra region, got {extra_max_alpha}"
        );
    }
}
