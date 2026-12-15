use super::*;

fn display(id: &str, x: f64, y: f64, width: f64, height: f64, scale: f64) -> Display {
    Display {
        id: id.into(),
        bounds: Rect {
            x,
            y,
            width,
            height,
        },
        scale_factor: scale,
    }
}

#[test]
fn converts_logical_and_physical_coordinates_for_dpi() {
    let logical = Point { x: -120.0, y: 45.0 };
    let physical = logical_to_physical(logical, 1.5).unwrap();
    assert_eq!(physical, Point { x: -180.0, y: 67.5 });
    assert_eq!(physical_to_logical(physical, 1.5).unwrap(), logical);
    assert!(logical_to_physical(logical, 0.0).is_err());
}

#[test]
fn clamps_negative_coordinates_and_recovers_from_removed_display() {
    let displays = vec![
        display("left", -1920.0, 0.0, 1920.0, 1080.0, 1.0),
        display("main", 0.0, 0.0, 1920.0, 1080.0, 1.0),
    ];
    assert_eq!(
        clamp_window(
            Point {
                x: -2000.0,
                y: -20.0
            },
            Size {
                width: 200.0,
                height: 100.0
            },
            &displays
        )
        .unwrap(),
        Point { x: -1920.0, y: 0.0 }
    );
    let remaining = vec![displays[1].clone()];
    assert_eq!(
        clamp_window(
            Point {
                x: -1600.0,
                y: 300.0
            },
            Size {
                width: 200.0,
                height: 100.0
            },
            &remaining
        )
        .unwrap(),
        Point { x: 0.0, y: 300.0 }
    );
}

#[test]
fn chooses_nearest_display_and_handles_oversized_windows() {
    let displays = vec![
        display("a", 0.0, 0.0, 100.0, 100.0, 1.0),
        display("b", 300.0, 0.0, 100.0, 100.0, 2.0),
    ];
    assert_eq!(
        nearest_display(Point { x: 260.0, y: 50.0 }, &displays)
            .unwrap()
            .id,
        "b"
    );
    assert_eq!(
        clamp_window(
            Point { x: 350.0, y: 20.0 },
            Size {
                width: 200.0,
                height: 150.0
            },
            &displays
        )
        .unwrap(),
        Point { x: 300.0, y: 0.0 }
    );
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// 1920x1080 with a 48px taskbar leaves a 1032px work area.
const WORK_AREA: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: 1920.0,
    height: 1032.0,
};
const POPOVER: Size = Size {
    width: 340.0,
    height: 600.0,
};

/// The five spots on the Placement artboard: each opens toward the middle.
#[test]
fn popover_opens_toward_the_screen_centre_from_every_corner() {
    let cases = [
        // (Bite, expected origin, horizontal, vertical)
        (
            rect(40.0, 900.0, 76.0, 76.0),
            (128.0, 376.0),
            HorizontalSide::Right,
            VerticalSide::Up,
        ),
        (
            rect(1800.0, 900.0, 76.0, 76.0),
            (1448.0, 376.0),
            HorizontalSide::Left,
            VerticalSide::Up,
        ),
        (
            rect(40.0, 40.0, 76.0, 76.0),
            (128.0, 40.0),
            HorizontalSide::Right,
            VerticalSide::Down,
        ),
        (
            rect(1800.0, 40.0, 76.0, 76.0),
            (1448.0, 40.0),
            HorizontalSide::Left,
            VerticalSide::Down,
        ),
    ];
    for (bite, (x, y), horizontal, vertical) in cases {
        let placed = place_toward_center(bite, POPOVER, WORK_AREA, 12.0, PLACEMENT_MARGIN);
        assert_eq!(placed.rect, rect(x, y, 340.0, 600.0), "Bite at {bite:?}");
        assert_eq!(placed.horizontal, horizontal);
        assert_eq!(placed.vertical, vertical);
    }
}

#[test]
fn popover_with_no_room_on_either_side_is_clamped_inside_the_margin() {
    let small = rect(0.0, 0.0, 800.0, 600.0);
    let placed = place_toward_center(
        rect(300.0, 500.0, 60.0, 60.0),
        Size {
            width: 500.0,
            height: 240.0,
        },
        small,
        12.0,
        PLACEMENT_MARGIN,
    );
    // Neither 372 + 500 nor 300 - 12 - 500 fits, so the preferred right side
    // stands and the clamp pulls it back to 800 - 8 - 500.
    assert_eq!(placed.rect, rect(292.0, 320.0, 500.0, 240.0));
    assert_eq!(placed.horizontal, HorizontalSide::Right);
}

/// A popover taller than the work area keeps its width and is cut to the usable
/// height, starting at the top margin, so the renderer scrolls inside it.
#[test]
fn oversized_popover_keeps_its_width_and_shrinks_to_the_usable_height() {
    let placed = place_toward_center(
        rect(100.0, 800.0, 76.0, 76.0),
        Size {
            width: 340.0,
            height: 1200.0,
        },
        WORK_AREA,
        12.0,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.rect, rect(188.0, 8.0, 340.0, 1016.0));
}

/// A secondary display left of the primary has negative coordinates; the
/// halves are measured against that display, not against the origin.
#[test]
fn popover_placement_works_on_a_display_with_negative_coordinates() {
    let left_display = rect(-1920.0, 0.0, 1920.0, 1032.0);
    let placed = place_toward_center(
        rect(-100.0, 900.0, 76.0, 76.0),
        POPOVER,
        left_display,
        12.0,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.rect, rect(-452.0, 376.0, 340.0, 600.0));
    assert_eq!(placed.horizontal, HorizontalSide::Left);
    assert_eq!(placed.vertical, VerticalSide::Up);
}

/// macOS starts the work area below the menu bar; a top-left Bite opens down
/// from its own top edge and never above y=25 + margin.
#[test]
fn popover_stays_below_the_menu_bar() {
    let mac = rect(0.0, 25.0, 1440.0, 875.0);
    let placed = place_toward_center(
        rect(10.0, 20.0, 76.0, 76.0),
        POPOVER,
        mac,
        12.0,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.rect.y, 33.0);
}

#[test]
fn side_choice_keeps_the_preference_unless_only_the_other_side_fits() {
    assert!(keeps_first(true, true, true));
    assert!(!keeps_first(true, false, true));
    assert!(keeps_first(true, false, false));
    assert!(!keeps_first(false, true, true));
    assert!(keeps_first(false, true, false));
    assert!(!keeps_first(false, false, false));
}

/// Real-device regression (150 % display): opening the Compact card drops
/// Bite's 32 px walking room, which moved Bite 48 physical px on screen. The
/// window must move instead so Bite stays exactly where it was.
#[test]
fn opening_the_compact_card_keeps_bite_in_place_on_screen() {
    let scale = 1.5;
    let collapsed = rect(40.0, 960.0, 294.0 * scale, 52.0 * scale);
    let bite_before = rect(32.0 * scale, 0.0, 52.0 * scale, 52.0 * scale);
    // Expanded: Bite at the window's left edge, at the bottom of a card that
    // grew upward.
    let bite_after = rect(0.0, 278.0 * scale, 52.0 * scale, 52.0 * scale);
    let size = Size {
        width: 354.0 * scale,
        height: 330.0 * scale,
    };
    let placed = fit_keeping_anchor(
        collapsed,
        Some(bite_before),
        bite_after,
        size,
        rect(0.0, 0.0, 2880.0, 1548.0),
        PLACEMENT_MARGIN * scale,
    );
    let bite_on_screen = |window: Rect, bite: Rect| (window.x + bite.x, window.y + bite.y);
    assert_eq!(
        bite_on_screen(placed.rect, bite_after),
        bite_on_screen(collapsed, bite_before)
    );
    assert_eq!(placed.horizontal, HorizontalSide::Right);
    assert_eq!(placed.vertical, VerticalSide::Up);

    // Collapsing reverses it exactly.
    let back = fit_keeping_anchor(
        placed.rect,
        Some(bite_after),
        bite_before,
        Size {
            width: collapsed.width,
            height: collapsed.height,
        },
        rect(0.0, 0.0, 2880.0, 1548.0),
        PLACEMENT_MARGIN * scale,
    );
    assert_eq!(back.rect, collapsed);
}

/// A walk moves Bite inside a window of unchanged size: the window must stay,
/// or Bite would appear frozen while the capsule slid.
#[test]
fn a_walk_inside_a_fixed_window_does_not_move_the_window() {
    let window = rect(500.0, 900.0, 294.0, 52.0);
    let placed = fit_keeping_anchor(
        window,
        Some(rect(32.0, 0.0, 52.0, 52.0)),
        rect(10.0, 0.0, 52.0, 52.0),
        Size {
            width: 294.0,
            height: 52.0,
        },
        WORK_AREA,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.rect, window);
}

/// Dropping Compact past the screen midpoint flips the capsule to Bite's other
/// side without resizing; the re-layout must still keep Bite where it was let go.
#[test]
fn a_relayout_after_the_sides_flip_keeps_bite_on_screen() {
    let window = rect(1200.0, 900.0, 354.0, 52.0);
    let before = rect(0.0, 0.0, 52.0, 52.0);
    let after = rect(302.0, 0.0, 52.0, 52.0);
    let size = Size {
        width: 354.0,
        height: 52.0,
    };
    let placed = relayout_keeping_anchor(
        window,
        Some(before),
        after,
        size,
        WORK_AREA,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.rect.x + after.x, window.x + before.x);
    assert_eq!(placed.rect.y, window.y);
    // The ordinary fit leaves the origin alone at the same size (a walk).
    let walk = fit_keeping_anchor(
        window,
        Some(before),
        after,
        size,
        WORK_AREA,
        PLACEMENT_MARGIN,
    );
    assert_eq!(walk.rect, window);
}

#[test]
fn content_opens_toward_the_centre_and_stays_inside_the_work_area() {
    // Bite in the top-right: the content belongs to its left and below.
    let placed = fit_keeping_anchor(
        rect(1800.0, 20.0, 100.0, 52.0),
        None,
        rect(48.0, 0.0, 52.0, 52.0),
        Size {
            width: 354.0,
            height: 330.0,
        },
        WORK_AREA,
        PLACEMENT_MARGIN,
    );
    assert_eq!(placed.horizontal, HorizontalSide::Left);
    assert_eq!(placed.vertical, VerticalSide::Down);
    // 1800 + 354 would leave the work area: clamped to 1920 - 8 - 354.
    assert_eq!(placed.rect, rect(1558.0, 20.0, 354.0, 330.0));
}

#[test]
fn full_widget_snaps_to_a_corner_within_24px() {
    let widget = |x, y| rect(x, y, 360.0, 234.0);
    assert_eq!(
        snap_to_corner(widget(20.0, 30.0), WORK_AREA, 24.0, PLACEMENT_MARGIN),
        Point { x: 8.0, y: 8.0 }
    );
    assert_eq!(
        snap_to_corner(widget(1540.0, 790.0), WORK_AREA, 24.0, PLACEMENT_MARGIN),
        Point {
            x: 1552.0,
            y: 790.0
        }
    );
    // 33px from the left edge stays put; a mid-screen drop is left alone.
    assert_eq!(
        snap_to_corner(widget(41.0, 300.0), WORK_AREA, 24.0, PLACEMENT_MARGIN),
        Point { x: 41.0, y: 300.0 }
    );
}

#[test]
fn fullscreen_changes_visibility_without_touching_collection_revision() {
    let state = RuntimeState {
        collection_revision: 42,
        fullscreen: false,
        overlay_visible: true,
        panel_visible: true,
    };
    let hidden = apply_fullscreen(&state, true);
    assert_eq!(
        hidden,
        RuntimeState {
            collection_revision: 42,
            fullscreen: true,
            overlay_visible: false,
            panel_visible: false
        }
    );
    assert_eq!(state.collection_revision, 42);
}

#[test]
fn fullscreen_rect_must_cover_the_monitor_in_both_dimensions() {
    let monitor = Rect {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1080.0,
    };
    assert!(super::rect_covers_monitor(monitor, monitor));
    assert!(!super::rect_covers_monitor(
        Rect {
            width: 1920.0,
            height: 1040.0,
            ..monitor
        },
        monitor,
    ));
}

#[test]
fn autostart_is_idempotent_and_reports_visible_degradation() {
    let mut adapter = FakeAutostart {
        supported: true,
        ..Default::default()
    };
    assert_eq!(
        set_autostart(&mut adapter, true).unwrap(),
        CapabilityDiagnostic::Available
    );
    assert_eq!(
        set_autostart(&mut adapter, true).unwrap(),
        CapabilityDiagnostic::Available
    );
    assert_eq!(adapter.enable_calls, 1);
    assert_eq!(
        set_autostart(&mut adapter, false).unwrap(),
        CapabilityDiagnostic::Available
    );
    assert_eq!(adapter.enable_calls, 2);
    let mut unsupported = FakeAutostart::default();
    assert!(matches!(
        set_autostart(&mut unsupported, true).unwrap(),
        CapabilityDiagnostic::Unavailable { .. }
    ));
    assert_eq!(unsupported.enable_calls, 0);
    let capabilities = PlatformCapabilities::linux_wayland(false, false, false);
    assert!(matches!(
        capabilities.always_on_top,
        CapabilityDiagnostic::Unavailable { .. }
    ));
    assert!(matches!(
        capabilities.fullscreen_detection,
        CapabilityDiagnostic::Unavailable { .. }
    ));
    assert!(matches!(
        capabilities.hide_show_hotkey,
        CapabilityDiagnostic::Unavailable { .. }
    ));
    assert_eq!(
        PlatformCapabilities::linux_wayland(true, true, true).hide_show_hotkey,
        CapabilityDiagnostic::Available
    );
}

/// The startup registration path reports through this mapping, so an inverted
/// or dropped branch here would tell the panel a claimed shortcut is live.
#[test]
fn hide_show_hotkey_capability_reports_both_registration_outcomes() {
    assert_eq!(
        hide_show_hotkey_capability(Ok::<(), ()>(())),
        CapabilityDiagnostic::Available
    );
    assert!(matches!(
        hide_show_hotkey_capability(Err::<(), ()>(())),
        CapabilityDiagnostic::Unavailable { .. }
    ));
}

#[test]
fn native_commands_are_authorized_by_window_label() {
    assert!(command_allowed("overlay", NativeCommand::GetCollectorMode));
    assert!(command_allowed("overlay", NativeCommand::TogglePanel));
    assert!(!command_allowed("overlay", NativeCommand::ResizePanel));
    assert!(command_allowed("overlay", NativeCommand::GetProviderStates));
    assert!(command_allowed("overlay", NativeCommand::GetHostMetrics));
    assert!(command_allowed("panel", NativeCommand::GetHostMetrics));
    assert!(!command_allowed("unknown", NativeCommand::GetHostMetrics));
    assert!(command_allowed("overlay", NativeCommand::GetSettings));
    assert!(command_allowed("overlay", NativeCommand::GetPetPackage));
    // Bite's gestures, footprint and tray mirror belong to the overlay alone.
    for command in [
        NativeCommand::OpenPanel,
        NativeCommand::FitOverlay,
        NativeCommand::UpdateTray,
    ] {
        assert!(command_allowed("overlay", command));
        assert!(!command_allowed("panel", command));
        assert!(!command_allowed("unknown", command));
    }
    assert!(command_allowed(
        "overlay",
        NativeCommand::GetPlatformCapabilities
    ));
    assert!(command_allowed("overlay", NativeCommand::SavePosition));
    assert!(!command_allowed("overlay", NativeCommand::RefreshProvider));
    assert!(!command_allowed("overlay", NativeCommand::UpdateSettings));
    assert!(!command_allowed("overlay", NativeCommand::HidePanel));
    assert!(!command_allowed("overlay", NativeCommand::Quit));
    assert!(command_allowed("panel", NativeCommand::UpdateSettings));
    assert!(command_allowed("panel", NativeCommand::GetCollectorMode));
    assert!(command_allowed("panel", NativeCommand::Quit));
    assert!(command_allowed("panel", NativeCommand::HidePanel));
    assert!(command_allowed("panel", NativeCommand::ResizePanel));
    assert!(!command_allowed("panel", NativeCommand::SavePosition));
    // The pet gesture is the overlay's; the panel dismisses itself with `hide_panel`.
    assert!(!command_allowed("panel", NativeCommand::TogglePanel));
    assert!(!command_allowed("unknown", NativeCommand::TogglePanel));
    // The context menu is the pet's gesture; item actions run in Rust, so the
    // overlay still cannot call `quit` or the other panel-only commands.
    assert!(command_allowed("overlay", NativeCommand::ShowPetMenu));
    assert!(!command_allowed("panel", NativeCommand::ShowPetMenu));
    assert!(!command_allowed("unknown", NativeCommand::ShowPetMenu));
}

#[test]
fn pet_menu_ids_map_to_their_actions_and_unknown_ids_to_none() {
    assert_eq!(
        pet_menu_action(PET_MENU_TOGGLE_PANEL_ID),
        Some(PetMenuAction::TogglePanel)
    );
    assert_eq!(
        pet_menu_action(PET_MENU_HIDE_PET_ID),
        Some(PetMenuAction::HidePet)
    );
    assert_eq!(pet_menu_action(PET_MENU_QUIT_ID), Some(PetMenuAction::Quit));
    // Ids from other menus (or future items) must fall through untouched.
    assert_eq!(pet_menu_action("unrelated-menu-item"), None);
}

/// The update notice and the Settings check both live in the panel. Granting
/// the overlay any of these would let the always-on-top pet window start an
/// install, which is a gesture it has no UI for.
#[test]
fn the_overlay_cannot_reach_update_commands() {
    for command in [
        NativeCommand::GetUpdateState,
        NativeCommand::CheckForUpdate,
        NativeCommand::InstallUpdate,
    ] {
        assert!(!command_allowed("overlay", command), "{command:?}");
        assert!(command_allowed("panel", command), "{command:?}");
        assert!(!command_allowed("anything-else", command), "{command:?}");
    }
}

#[test]
fn a_visible_or_pending_panel_is_hidden_and_a_hidden_one_is_shown() {
    assert_eq!(panel_toggle(false, false), PanelToggle::Show);
    assert_eq!(panel_toggle(true, false), PanelToggle::Hide);
    // Rapid double-clicks: the second one cancels the reveal the first armed
    // rather than arming a second one on a panel that is already on its way.
    assert_eq!(panel_toggle(false, true), PanelToggle::Hide);
    assert_eq!(panel_toggle(true, true), PanelToggle::Hide);
}

#[test]
fn fullscreen_exit_does_not_restore_a_hotkey_hidden_overlay() {
    assert!(should_restore_overlay_after_fullscreen(false, false));
    assert!(!should_restore_overlay_after_fullscreen(true, false));
}

#[test]
fn fullscreen_exit_does_not_restore_a_tray_only_overlay() {
    assert!(!should_restore_overlay_after_fullscreen(false, true));
    assert!(!should_restore_overlay_after_fullscreen(true, true));
}

#[test]
fn tray_only_needs_minimal_and_a_clickable_tray() {
    assert!(tray_only_active(true, true, "windows"));
    assert!(tray_only_active(true, true, "macos"));
    assert!(!tray_only_active(true, true, "linux"));
    assert!(!tray_only_active(false, true, "windows"));
    assert!(!tray_only_active(true, false, "macos"));
}

#[test]
fn tray_only_hotkey_uses_native_tray_rect_when_no_island_is_active() {
    let primary_area = Rect {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1032.0,
    };
    let tray_icon = Rect {
        x: 1740.0,
        y: 1040.0,
        width: 24.0,
        height: 24.0,
    };
    let island = Rect {
        x: 1620.0,
        y: 1040.0,
        width: 84.0,
        height: 32.0,
    };
    // Even if Bite's hidden overlay was left on a second monitor (negative X),
    // the hotkey with no island routes through the native tray rect on primary.
    let target = tray_only_hotkey_target(None, Some(tray_icon));
    assert_eq!(target, TrayOnlyHotkeyTarget::Tray(tray_icon));
    if let TrayOnlyHotkeyTarget::Tray(anchor) = target {
        let placed = place_by_tray(
            anchor,
            Size {
                width: 340.0,
                height: 460.0,
            },
            primary_area,
            1.0,
        );
        assert!(placed.rect.x >= primary_area.x);
        assert!(placed.rect.x + placed.rect.width <= primary_area.x + primary_area.width);
    }
    assert_eq!(
        tray_only_hotkey_target(Some(island), Some(tray_icon)),
        TrayOnlyHotkeyTarget::Tray(island),
    );
    assert_eq!(
        tray_only_hotkey_target(None, None),
        TrayOnlyHotkeyTarget::PetFallback,
    );
}

#[test]
fn the_island_reads_only_the_tray_status_and_reports_its_click() {
    assert!(command_allowed("island", NativeCommand::GetTrayStatus));
    assert!(command_allowed("island", NativeCommand::ClickIsland));
    for command in [
        NativeCommand::GetSettings,
        NativeCommand::UpdateSettings,
        NativeCommand::TogglePanel,
        NativeCommand::UpdateTray,
        NativeCommand::Quit,
    ] {
        assert!(!command_allowed("island", command));
    }
    assert!(!command_allowed("overlay", NativeCommand::ClickIsland));
    assert!(command_allowed("panel", NativeCommand::ReanchorPanel));
    assert!(!command_allowed("overlay", NativeCommand::ReanchorPanel));
    assert!(!command_allowed("island", NativeCommand::ReanchorPanel));
    assert!(!command_allowed("panel", NativeCommand::GetTrayStatus));
}

#[test]
fn normalizes_supported_platform_names_and_falls_back_to_linux() {
    assert_eq!(super::platform_os("macos"), "macos");
    assert_eq!(super::platform_os("windows"), "windows");
    assert_eq!(super::platform_os("linux"), "linux");
    assert_eq!(super::platform_os("freebsd"), "linux");
}

#[test]
fn controller_recovers_position_anchors_panel_and_hides_only_presentation() {
    let mut adapter = FakePlatform {
        displays: vec![display("main", 0.0, 0.0, 800.0, 600.0, 1.0)],
        fullscreen: true,
        ..Default::default()
    };
    let recovered = recover_position(
        &adapter,
        Point {
            x: -500.0,
            y: 700.0,
        },
        Size {
            width: 100.0,
            height: 100.0,
        },
    )
    .unwrap();
    assert_eq!(recovered, Point { x: 0.0, y: 500.0 });
    assert_eq!(
        panel_position(
            &adapter,
            Rect {
                x: 700.0,
                y: 550.0,
                width: 80.0,
                height: 60.0
            },
            Size {
                width: 300.0,
                height: 240.0
            },
            8.0,
        )
        .unwrap(),
        Point { x: 392.0, y: 352.0 }
    );
    let state = RuntimeState {
        collection_revision: 9,
        fullscreen: false,
        overlay_visible: true,
        panel_visible: true,
    };
    let hidden = synchronize_fullscreen(&mut adapter, &state).unwrap();
    assert_eq!(hidden.collection_revision, 9);
    assert_eq!(
        adapter.commands,
        vec![WindowCommand::HidePet, WindowCommand::HidePanel]
    );
    assert!(!hidden.overlay_visible);
    assert!(!hidden.panel_visible);
}

#[derive(Default)]
struct FakePlatform {
    displays: Vec<Display>,
    fullscreen: bool,
    commands: Vec<WindowCommand>,
}

impl PlatformWindowAdapter for FakePlatform {
    fn execute(&mut self, command: WindowCommand) -> Result<CapabilityDiagnostic, PlatformError> {
        self.commands.push(command);
        Ok(CapabilityDiagnostic::Available)
    }
    fn displays(&self) -> Result<Vec<Display>, PlatformError> {
        Ok(self.displays.clone())
    }
    fn fullscreen_active(&self) -> Result<bool, PlatformError> {
        Ok(self.fullscreen)
    }
}

#[derive(Default)]
struct FakeAutostart {
    enabled: bool,
    enable_calls: usize,
    supported: bool,
}

impl AutostartAdapter for FakeAutostart {
    fn capability(&self) -> CapabilityDiagnostic {
        if self.supported {
            CapabilityDiagnostic::Available
        } else {
            CapabilityDiagnostic::Unavailable {
                reason: "autostart unavailable",
            }
        }
    }
    fn is_enabled(&self) -> Result<bool, PlatformError> {
        Ok(self.enabled)
    }
    fn set_enabled(&mut self, enabled: bool) -> Result<(), PlatformError> {
        self.enabled = enabled;
        self.enable_calls += 1;
        Ok(())
    }
}

#[test]
fn a_tray_popover_hangs_below_the_menu_bar_with_its_right_edge_past_the_item() {
    // macOS-like: menu bar at the top, work area starts under it.
    let area = Rect {
        x: 0.0,
        y: 28.0,
        width: 1440.0,
        height: 872.0,
    };
    let tray = Rect {
        x: 1240.0,
        y: 3.0,
        width: 62.0,
        height: 22.0,
    };
    let placed = place_by_tray(
        tray,
        Size {
            width: 340.0,
            height: 500.0,
        },
        area,
        1.0,
    );
    assert_eq!(placed.rect.x, 1302.0 + TRAY_RIGHT_OVERHANG - 340.0);
    assert_eq!(placed.rect.y, 28.0 + TRAY_GAP_BELOW);
    assert_eq!(placed.vertical, VerticalSide::Down);
}

#[test]
fn a_tray_popover_stands_above_the_taskbar_and_stays_on_screen() {
    // Windows-like: taskbar at the bottom, island near the right edge.
    let area = Rect {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1032.0,
    };
    let island = Rect {
        x: 1530.0,
        y: 1040.0,
        width: 92.0,
        height: 32.0,
    };
    let placed = place_by_tray(
        island,
        Size {
            width: 340.0,
            height: 600.0,
        },
        area,
        1.0,
    );
    assert_eq!(
        placed.rect.x + placed.rect.width,
        1622.0 + TRAY_RIGHT_OVERHANG
    );
    assert_eq!(placed.rect.y + placed.rect.height, 1032.0 - TRAY_GAP_ABOVE);
    assert_eq!(placed.vertical, VerticalSide::Up);

    // An item at the far right edge cannot push the popover off screen.
    let edge = Rect {
        x: 1900.0,
        y: 1040.0,
        width: 20.0,
        height: 32.0,
    };
    let clamped = place_by_tray(
        edge,
        Size {
            width: 340.0,
            height: 600.0,
        },
        area,
        2.0,
    );
    assert!(clamped.rect.x + clamped.rect.width <= 1920.0 - PLACEMENT_MARGIN * 2.0);
}
