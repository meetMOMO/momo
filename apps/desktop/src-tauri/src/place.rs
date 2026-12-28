//! Where the pet sits, and where the pointer is over it. Everything here counts in the units of the desktop, see `unit`.

pub type Spot = (f64, f64);

/// The pet window in CSS pixels. Just fits a display of 1366 × 768, and a call for help fits above the cat.
pub const SIZE: Spot = (400.0, 720.0);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub at: Spot,
    pub size: Spot,
}

/// macOS lays out several displays in points, and Tauri multiplies each number with the scale of the display it is
/// about. Only without that scale do they fit together. The other systems count in pixels.
pub fn unit(scale: f64) -> f64 {
    if cfg!(target_os = "macos") {
        scale
    } else {
        1.0
    }
}

pub fn corner(area: Area, size: Spot) -> Spot {
    keep(area, (f64::INFINITY, f64::INFINITY), size)
}

fn keep(area: Area, spot: Spot, size: Spot) -> Spot {
    let along =
        |spot: f64, start: f64, room: f64, length: f64| spot.min(start + room - length).max(start);
    (
        along(spot.0, area.at.0, area.size.0, size.0),
        along(spot.1, area.at.1, area.size.1, size.1),
    )
}

/// The place on a display that is nearest to the wanted one. The display it was on may be gone.
pub fn inside(areas: &[Area], spot: Spot, size: Spot) -> Option<Spot> {
    let way = |to: &Spot| (to.0 - spot.0).hypot(to.1 - spot.1);
    areas
        .iter()
        .map(|&area| keep(area, spot, size))
        .min_by(|a, b| way(a).total_cmp(&way(b)))
}

#[derive(Default)]
pub struct Pointer(Option<Spot>);

impl Pointer {
    /// What to tell the page: a place after a move over the window, nothing once after it has left.
    pub fn step(&mut self, pointer: Spot, window: Area, zoom: f64) -> Option<Option<Spot>> {
        let (x, y) = (pointer.0 - window.at.0, pointer.1 - window.at.1);
        let over = (0.0..window.size.0).contains(&x) && (0.0..window.size.1).contains(&y);
        let next = over.then_some((x / zoom, y / zoom));
        if next == self.0 {
            return None;
        }
        self.0 = next;
        Some(next)
    }
}

/// Tells when the window has come to rest, so that a drag is not saved on every pixel.
#[derive(Default)]
pub struct Rest {
    at: Spot,
    steps: u32,
}

impl Rest {
    const STEPS: u32 = 15;

    pub fn step(&mut self, at: Spot) -> bool {
        if at != self.at {
            *self = Self { at, steps: 0 };
        }
        self.steps = self.steps.saturating_add(1);
        self.steps == Self::STEPS
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEFT: Area = Area {
        at: (0.0, 25.0),
        size: (1440.0, 800.0),
    };
    const RIGHT: Area = Area {
        at: (1440.0, -200.0),
        size: (1920.0, 1080.0),
    };

    #[test]
    fn starts_at_the_bottom_right() {
        assert_eq!(corner(LEFT, SIZE), (1040.0, 105.0));
        assert_eq!(corner(RIGHT, SIZE), (2960.0, 160.0));
    }

    #[test]
    fn stays_on_a_display() {
        let both = [LEFT, RIGHT];
        for (wanted, given) in [
            ((100.0, 100.0), (100.0, 100.0)),
            ((-50.0, 0.0), (0.0, 25.0)),
            ((100.0, 900.0), (100.0, 105.0)),
            // Between two displays it goes to the one that has most of it.
            ((1100.0, 100.0), (1040.0, 100.0)),
            ((1400.0, 100.0), (1440.0, 100.0)),
            ((9000.0, 9000.0), (2960.0, 160.0)),
        ] {
            assert_eq!(inside(&both, wanted, SIZE), Some(given), "{wanted:?}");
        }
        // The right display is gone.
        assert_eq!(
            inside(&[LEFT], (2000.0, 100.0), SIZE),
            Some((1040.0, 100.0))
        );
        assert_eq!(inside(&[], (2000.0, 100.0), SIZE), None);
    }

    #[test]
    fn shows_its_top_left_on_a_display_that_is_too_small() {
        let small = Area {
            at: (10.0, 20.0),
            size: (300.0, 300.0),
        };
        assert_eq!(corner(small, SIZE), (10.0, 20.0));
    }

    #[test]
    fn reports_the_pointer_only_when_something_changed() {
        let window = |x| Area {
            at: (x, 50.0),
            size: SIZE,
        };
        let mut pointer = Pointer::default();
        assert_eq!(pointer.step((99.0, 60.0), window(100.0), 1.0), None);
        assert_eq!(
            pointer.step((110.0, 60.0), window(100.0), 1.0),
            Some(Some((10.0, 10.0)))
        );
        assert_eq!(pointer.step((110.0, 60.0), window(100.0), 1.0), None);
        // The window moved under it.
        assert_eq!(
            pointer.step((110.0, 60.0), window(105.0), 1.0),
            Some(Some((5.0, 10.0)))
        );
        assert_eq!(pointer.step((110.0, 60.0), window(300.0), 1.0), Some(None));
        assert_eq!(pointer.step((0.0, 0.0), window(300.0), 1.0), None);
    }

    #[test]
    fn reports_the_pointer_in_css_pixels() {
        let window = Area {
            at: (100.0, 100.0),
            size: (SIZE.0 * 2.0, SIZE.1 * 2.0),
        };
        assert_eq!(
            Pointer::default().step((300.0, 400.0), window, 2.0),
            Some(Some((100.0, 150.0)))
        );
    }

    #[test]
    fn rests_once_after_each_move() {
        let mut rest = Rest::default();
        let mut rests = |at, steps| (0..steps).filter(|_| rest.step(at)).count();
        assert_eq!(rests((1.0, 1.0), 10), 0);
        assert_eq!(rests((2.0, 1.0), 100), 1);
        assert_eq!(rests((1.0, 1.0), 100), 1);
    }
}
