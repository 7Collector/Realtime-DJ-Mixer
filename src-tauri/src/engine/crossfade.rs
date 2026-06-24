use std::f32::consts::FRAC_PI_2;

/// Computes the gains for deck A and deck B based on the crossfader position.
/// x is in the range [0.0, 1.0], where:
/// - 0.0 means full Deck A, 0.0 Deck B
/// - 0.5 means equal power (approx 0.707) for both
/// - 1.0 means 0.0 Deck A, full Deck B
#[inline]
pub fn crossfade_gains(x: f32) -> (f32, f32) {
    let x = x.clamp(0.0, 1.0);
    let theta = x * FRAC_PI_2;
    let gain_a = theta.cos();
    let gain_b = theta.sin();
    (gain_a, gain_b)
}
