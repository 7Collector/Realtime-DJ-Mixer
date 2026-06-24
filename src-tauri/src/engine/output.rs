use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use crate::engine::ring::Consumer;

struct LinearResampler {
    ratio: f32,
    t: f32,
    last_l: f32,
    last_r: f32,
    next_l: f32,
    next_r: f32,
}

impl LinearResampler {
    pub fn new(source_rate: f32, target_rate: f32) -> Self {
        Self {
            ratio: source_rate / target_rate,
            t: 0.0,
            last_l: 0.0,
            last_r: 0.0,
            next_l: 0.0,
            next_r: 0.0,
        }
    }

    #[inline]
    pub fn next(&mut self, consumer: &mut Consumer<f32>) -> (f32, f32) {
        let out_l = self.last_l + self.t * (self.next_l - self.last_l);
        let out_r = self.last_r + self.t * (self.next_r - self.last_r);

        self.t += self.ratio;
        while self.t >= 1.0 {
            self.last_l = self.next_l;
            self.last_r = self.next_r;
            if let (Ok(l), Ok(r)) = (consumer.pop(), consumer.pop()) {
                self.next_l = l;
                self.next_r = r;
            } else {
                self.next_l = 0.0;
                self.next_r = 0.0;
            }
            self.t -= 1.0;
        }

        (out_l, out_r)
    }
}

#[derive(serde::Serialize)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
}

pub fn get_audio_devices() -> Vec<DeviceInfo> {
    let host = cpal::default_host();
    let mut devices = Vec::new();
    if let Ok(device_list) = host.output_devices() {
        for (i, dev) in device_list.enumerate() {
            let name = dev.name().unwrap_or_else(|_| format!("Device {}", i));
            devices.push(DeviceInfo {
                id: name.clone(),
                name,
            });
        }
    }
    devices
}

pub fn find_device_by_name(name: &str) -> Option<cpal::Device> {
    let host = cpal::default_host();
    if let Ok(device_list) = host.output_devices() {
        for dev in device_list {
            if let Ok(dev_name) = dev.name() {
                if dev_name == name {
                    return Some(dev);
                }
            }
        }
    }
    None
}

pub fn build_output_stream(
    device: &cpal::Device,
    mut consumer: Consumer<f32>,
) -> Result<cpal::Stream, String> {
    let config = device.default_output_config()
        .map_err(|e| format!("No default output config: {:?}", e))?;
    
    let sample_rate = config.sample_rate().0 as f32;
    let channels = config.channels();
    let sample_format = config.sample_format();

    let mut resampler = LinearResampler::new(48000.0, sample_rate);
    let err_fn = |err| eprintln!("An error occurred on output stream: {}", err);

    let stream = match sample_format {
        cpal::SampleFormat::F32 => {
            device.build_output_stream(
                &config.into(),
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    for frame in data.chunks_mut(channels as usize) {
                        let (l, r) = resampler.next(&mut consumer);
                        if channels == 1 {
                            frame[0] = (l + r) * 0.5;
                        } else if channels >= 2 {
                            frame[0] = l;
                            frame[1] = r;
                            for j in 2..channels as usize {
                                frame[j] = 0.0;
                            }
                        }
                    }
                },
                err_fn,
                None
            )
        }
        cpal::SampleFormat::I16 => {
            device.build_output_stream(
                &config.into(),
                move |data: &mut [i16], _: &cpal::OutputCallbackInfo| {
                    for frame in data.chunks_mut(channels as usize) {
                        let (l, r) = resampler.next(&mut consumer);
                        let l_i16 = (l.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                        let r_i16 = (r.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                        if channels == 1 {
                            frame[0] = ((l_i16 as i32 + r_i16 as i32) / 2) as i16;
                        } else if channels >= 2 {
                            frame[0] = l_i16;
                            frame[1] = r_i16;
                            for j in 2..channels as usize {
                                frame[j] = 0;
                            }
                        }
                    }
                },
                err_fn,
                None
            )
        }
        cpal::SampleFormat::U16 => {
            device.build_output_stream(
                &config.into(),
                move |data: &mut [u16], _: &cpal::OutputCallbackInfo| {
                    for frame in data.chunks_mut(channels as usize) {
                        let (l, r) = resampler.next(&mut consumer);
                        let l_u16 = (((l.clamp(-1.0, 1.0) + 1.0) * 0.5) * u16::MAX as f32) as u16;
                        let r_u16 = (((r.clamp(-1.0, 1.0) + 1.0) * 0.5) * u16::MAX as f32) as u16;
                        if channels == 1 {
                            frame[0] = ((l_u16 as u32 + r_u16 as u32) / 2) as u16;
                        } else if channels >= 2 {
                            frame[0] = l_u16;
                            frame[1] = r_u16;
                            for j in 2..channels as usize {
                                frame[j] = 0;
                            }
                        }
                    }
                },
                err_fn,
                None
            )
        }
        _ => return Err("Unsupported sample format".to_string()),
    }.map_err(|e| format!("Failed to build stream: {:?}", e))?;

    stream.play().map_err(|e| format!("Failed to play stream: {:?}", e))?;

    Ok(stream)
}
