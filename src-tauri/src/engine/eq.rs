use std::f32::consts::PI;

#[derive(Clone, Debug)]
pub struct BiquadCoefficients {
    pub b0: f32,
    pub b1: f32,
    pub b2: f32,
    pub a1: f32,
    pub a2: f32,
}

impl BiquadCoefficients {
    #[allow(dead_code)]
    pub fn identity() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
        }
    }

    /// Standard resonant low-pass filter (Butterworth Q = 0.707)
    pub fn low_pass(sample_rate: f32, freq: f32) -> Self {
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * 0.7071); // Q = 0.707

        let b0 = (1.0 - cos_w0) / 2.0;
        let b1 = 1.0 - cos_w0;
        let b2 = (1.0 - cos_w0) / 2.0;
        let a0 = 1.0 + alpha;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha;

        Self { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
    }

    /// Standard resonant high-pass filter (Butterworth Q = 0.707)
    pub fn high_pass(sample_rate: f32, freq: f32) -> Self {
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * 0.7071); // Q = 0.707

        let b0 = (1.0 + cos_w0) / 2.0;
        let b1 = -(1.0 + cos_w0);
        let b2 = (1.0 + cos_w0) / 2.0;
        let a0 = 1.0 + alpha;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha;

        Self { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
    }

    pub fn low_shelf(sample_rate: f32, freq: f32, gain_db: f32) -> Self {
        let fs = sample_rate;
        let f0 = freq;
        let db_gain = gain_db;

        // DJ mixer eq cut optimization: if gain is very low, make it a steep cut or limit it.
        // Clamp gain to our range [-26.0, 6.0]
        let db_gain = db_gain.clamp(-26.0, 6.0);

        // Standard low shelf formulas
        let a = 10.0f32.powf(db_gain / 40.0);
        let w0 = 2.0 * PI * f0 / fs;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        
        // S = 1.0 (shelf slope)
        let alpha = sin_w0 / 2.0 * ((a + 1.0 / a) * (1.0 / 1.0 - 1.0) + 2.0).max(0.0).sqrt();
        let a_sqrt_2_alpha = 2.0 * a.sqrt() * alpha;

        let b0 = a * ((a + 1.0) - (a - 1.0) * cos_w0 + a_sqrt_2_alpha);
        let b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) - (a - 1.0) * cos_w0 - a_sqrt_2_alpha);
        
        let a0 = (a + 1.0) + (a - 1.0) * cos_w0 + a_sqrt_2_alpha;
        let a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) + (a - 1.0) * cos_w0 - a_sqrt_2_alpha;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    pub fn peaking_mid(sample_rate: f32, freq: f32, gain_db: f32, q: f32) -> Self {
        let fs = sample_rate;
        let f0 = freq;
        let db_gain = gain_db.clamp(-26.0, 6.0);

        let a = 10.0f32.powf(db_gain / 40.0);
        let w0 = 2.0 * PI * f0 / fs;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha / a;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    pub fn high_shelf(sample_rate: f32, freq: f32, gain_db: f32) -> Self {
        let fs = sample_rate;
        let f0 = freq;
        let db_gain = gain_db.clamp(-26.0, 6.0);

        let a = 10.0f32.powf(db_gain / 40.0);
        let w0 = 2.0 * PI * f0 / fs;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        
        // S = 1.0
        let alpha = sin_w0 / 2.0 * ((a + 1.0 / a) * (1.0 / 1.0 - 1.0) + 2.0).max(0.0).sqrt();
        let a_sqrt_2_alpha = 2.0 * a.sqrt() * alpha;

        let b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + a_sqrt_2_alpha);
        let b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - a_sqrt_2_alpha);
        
        let a0 = (a + 1.0) - (a - 1.0) * cos_w0 + a_sqrt_2_alpha;
        let a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) - (a - 1.0) * cos_w0 - a_sqrt_2_alpha;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

#[derive(Clone, Debug)]
pub struct BiquadState {
    x1: f32,
    x2: f32,
    pub y1: f32,
    pub y2: f32,
}

impl BiquadState {
    pub fn new() -> Self {
        Self {
            x1: 0.0,
            x2: 0.0,
            y1: 0.0,
            y2: 0.0,
        }
    }

    #[inline]
    pub fn process(&mut self, x: f32, coef: &BiquadCoefficients) -> f32 {
        let y = coef.b0 * x + coef.b1 * self.x1 + coef.b2 * self.x2 - coef.a1 * self.y1 - coef.a2 * self.y2;
        
        // Prevent denormals
        let y = if y.abs() < 1e-25 { 0.0 } else { y };

        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = y;

        y
    }
}

#[derive(Clone, Debug)]
pub enum BandType {
    LowShelf,
    Peaking,
    HighShelf,
    LowPass,
    HighPass,
}

#[derive(Clone, Debug)]
pub struct EqBand {
    pub band_type: BandType,
    pub freq: f32,
    pub coef: BiquadCoefficients,
    pub state_l: BiquadState,
    pub state_r: BiquadState,
    pub last_gain_db: f32,
}

impl EqBand {
    pub fn new(band_type: BandType, freq: f32, sample_rate: f32) -> Self {
        let coef = match band_type {
            BandType::LowShelf => BiquadCoefficients::low_shelf(sample_rate, freq, 0.0),
            BandType::Peaking => BiquadCoefficients::peaking_mid(sample_rate, freq, 0.0, 1.0),
            BandType::HighShelf => BiquadCoefficients::high_shelf(sample_rate, freq, 0.0),
            BandType::LowPass => BiquadCoefficients::low_pass(sample_rate, freq),
            BandType::HighPass => BiquadCoefficients::high_pass(sample_rate, freq),
        };

        Self {
            band_type,
            freq,
            coef,
            state_l: BiquadState::new(),
            state_r: BiquadState::new(),
            last_gain_db: 0.0,
        }
    }

    pub fn update(&mut self, sample_rate: f32, gain_db: f32) {
        if (gain_db - self.last_gain_db).abs() < 0.01 {
            return;
        }
        self.last_gain_db = gain_db;
        self.coef = match self.band_type {
            BandType::LowShelf => BiquadCoefficients::low_shelf(sample_rate, self.freq, gain_db),
            BandType::Peaking => BiquadCoefficients::peaking_mid(sample_rate, self.freq, gain_db, 1.0),
            BandType::HighShelf => BiquadCoefficients::high_shelf(sample_rate, self.freq, gain_db),
            BandType::LowPass => BiquadCoefficients::low_pass(sample_rate, self.freq),
            BandType::HighPass => BiquadCoefficients::high_pass(sample_rate, self.freq),
        };
    }

    #[inline]
    pub fn process(&mut self, sample_l: f32, sample_r: f32) -> (f32, f32) {
        let out_l = self.state_l.process(sample_l, &self.coef);
        let out_r = self.state_r.process(sample_r, &self.coef);
        (out_l, out_r)
    }
}

#[derive(Clone, Debug)]
pub struct ThreeBandEq {
    pub low: EqBand,
    pub mid: EqBand,
    pub high: EqBand,
    pub lpf: EqBand,   // resonant low-pass filter
    pub hpf: EqBand,   // resonant high-pass filter
    sample_rate: f32,
    last_filter_freq: f32, // >0 = LPF, <0 = HPF, 0 = bypass
}

impl ThreeBandEq {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            low: EqBand::new(BandType::LowShelf, 250.0, sample_rate),
            mid: EqBand::new(BandType::Peaking, 1000.0, sample_rate),
            high: EqBand::new(BandType::HighShelf, 4000.0, sample_rate),
            lpf: EqBand::new(BandType::LowPass, 20000.0, sample_rate),
            hpf: EqBand::new(BandType::HighPass, 20.0, sample_rate),
            sample_rate,
            last_filter_freq: 0.0,
        }
    }

    pub fn update(&mut self, low_db: f32, mid_db: f32, high_db: f32) {
        self.low.update(self.sample_rate, low_db);
        self.mid.update(self.sample_rate, mid_db);
        self.high.update(self.sample_rate, high_db);
    }

    /// Update the resonant filter. freq > 0 sets LPF cutoff, freq < 0 sets HPF cutoff,
    /// freq = 0 bypasses filter. Values are in Hz, clamped to audible range.
    pub fn update_filter(&mut self, filter_freq: f32) {
        if (filter_freq - self.last_filter_freq).abs() < 0.5 {
            return;
        }
        self.last_filter_freq = filter_freq;
        if filter_freq > 0.0 {
            // Low-pass filter: update the LPF cutoff
            let freq = filter_freq.clamp(100.0, 20000.0);
            self.lpf.coef = BiquadCoefficients::low_pass(self.sample_rate, freq);
            // Bypass HPF by setting cutoff to 20 Hz (inaudible)
            self.hpf.coef = BiquadCoefficients::high_pass(self.sample_rate, 20.0);
        } else if filter_freq < 0.0 {
            // High-pass filter: update HPF cutoff
            let freq = (-filter_freq).clamp(20.0, 1000.0);
            self.hpf.coef = BiquadCoefficients::high_pass(self.sample_rate, freq);
            // Bypass LPF by setting cutoff to 20 kHz
            self.lpf.coef = BiquadCoefficients::low_pass(self.sample_rate, 20000.0);
        }
        // filter_freq == 0.0 means bypass — both are set to inaudible extremes
        if filter_freq == 0.0 {
            self.lpf.coef = BiquadCoefficients::low_pass(self.sample_rate, 20000.0);
            self.hpf.coef = BiquadCoefficients::high_pass(self.sample_rate, 20.0);
        }
    }

    #[inline]
    pub fn process(&mut self, sample_l: f32, sample_r: f32) -> (f32, f32) {
        let (l1, r1) = self.low.process(sample_l, sample_r);
        let (l2, r2) = self.mid.process(l1, r1);
        let (l3, r3) = self.high.process(l2, r2);
        let (l4, r4) = self.lpf.process(l3, r3);
        self.hpf.process(l4, r4)
    }
}
