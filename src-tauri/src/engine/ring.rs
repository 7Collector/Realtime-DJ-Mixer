pub use rtrb::{RingBuffer, Producer, Consumer};

pub fn create_buffer(capacity: usize) -> (Producer<f32>, Consumer<f32>) {
    RingBuffer::new(capacity)
}
