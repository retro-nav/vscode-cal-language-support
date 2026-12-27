use std::{fs, env, time::Instant, thread};
const ID: u8 = 1; const QID: u8 = 2; const STR: u8 = 3; const NUM: u8 = 4; const OP: u8 = 5; const COM: u8 = 6; const BR: u8 = 7;
const fn cls() -> [u8; 256] { let mut t = [0u8; 256]; let mut c = 0; while c < 256 { let x = c as u8; t[c] = if x == 32 || x == 9 || x == 10 || x == 13 { 1 } else if x >= 48 && x <= 57 { 2 } else if (x >= 65 && x <= 90) || (x >= 97 && x <= 122) || x == 95 || x > 127 { 3 } else { 0 }; c += 1 } t }
static CLS: [u8; 256] = cls();
pub struct Tok { k: u8, s: u32, e: u32 }
fn at(s: &[u8], i: usize) -> u8 { if i < s.len() { s[i] } else { 0 } }
fn cl(s: &[u8], i: usize) -> u8 { CLS[s[i] as usize] }
fn lex(s: &[u8]) -> Vec<Tok> {
  let len = s.len(); let mut v = Vec::with_capacity(len / 4 + 16); let mut i = 0; let mut code = false;
  while i < len { let c = s[i]; let k = CLS[c as usize]; if k == 1 { i += 1; continue } let b = i; let mut t = OP;
    if k == 3 { i += 1; while i < len && cl(s, i) >= 2 { i += 1 } t = ID;
      if i - b == 4 && s[b..].starts_with(b"CODE") && (b < 3 || s[b - 3] == 10) { code = true } else if i - b == 6 && (b == 0 || s[b - 1] == 10) && s[b..].starts_with(b"OBJECT") { code = false }
    } else if k == 2 { i += 1; while i < len && cl(s, i) == 2 { i += 1 } if i + 1 < len && s[i] == 46 && cl(s, i + 1) == 2 { i += 1; while i < len && cl(s, i) == 2 { i += 1 } } t = NUM
    } else if c == 39 && code { i += 1; while i < len { let d = s[i]; if d == 39 { if at(s, i + 1) == 39 { i += 2; continue } i += 1; break } if d == 10 { break } i += 1 } t = STR
    } else if c == 34 { i += 1; while i < len { let d = s[i]; i += 1; if d == 34 || d == 10 { break } } t = QID
    } else if c == 47 && at(s, i + 1) == 47 { while i < len && s[i] != 10 { i += 1 } t = COM
    } else if c == 123 { i += 1; if code && b > 0 && s[b - 1] != 10 && !(b >= 3 && s[b - 3] == 10 && s[b - 1] == 32 && s[b - 2] == 32) { while i < len { let d = s[i]; i += 1; if d == 125 { break } } t = COM } else { t = BR }
    } else if c == 125 { i += 1; t = BR
    } else { i += 1; let d = at(s, i); if (c == 58 && (d == 61 || d == 58)) || (c == 46 && d == 46) || (d == 61 && matches!(c, 60 | 62 | 43 | 45 | 42 | 47)) || (c == 60 && d == 62) { i += 1 } }
    v.push(Tok { k: t, s: b as u32, e: i as u32 }) } v }
fn symbols(s: &[u8], l: &[Tok]) -> Vec<(String, u32)> { let mut o = vec![]; for w in l.windows(2) { if w[0].k == ID && w[0].e - w[0].s == 9 && s[w[0].s as usize..].starts_with(b"PROCEDURE") && (w[1].k == ID || w[1].k == QID) { o.push((s[w[1].s as usize..w[1].e as usize].iter().map(|&c| c as char).collect(), w[0].s)) } } o }
fn main() { let a: Vec<String> = env::args().collect(); let jobs: usize = a[2].parse().unwrap(); let mut files: Vec<_> = fs::read_dir(&a[1]).unwrap().map(|e| e.unwrap().path()).collect(); files.sort();
  let t0 = Instant::now(); let hs: Vec<_> = (0..jobs).map(|j| { let fs_: Vec<_> = files.iter().enumerate().filter(|(i, _)| i % jobs == j).map(|(_, p)| p.clone()).collect(); thread::spawn(move || { let (mut t, mut y, mut b) = (0, 0, 0); let mut keep = vec![]; for f in fs_ { let s = fs::read(f).unwrap(); b += s.len(); let l = lex(&s); t += l.len(); let q = symbols(&s, &l); y += q.len(); keep.push(q) } (t, y, b, keep) }) }).collect();
  let r: Vec<_> = hs.into_iter().map(|h| h.join().unwrap()).collect(); let cold = t0.elapsed(); let (t, y, b) = r.iter().fold((0, 0, 0), |x, z| (x.0 + z.0, x.1 + z.1, x.2 + z.2));
  let big = fs::read(&a[3]).unwrap(); let mut ts = vec![]; for _ in 0..30 { let q = Instant::now(); let l = lex(&big); std::hint::black_box(symbols(&big, &l)); ts.push(q.elapsed().as_secs_f64() * 1e3) } let first = ts[0]; ts.sort_by(|a, b| a.partial_cmp(b).unwrap());
  let rss = fs::read_to_string("/proc/self/status").unwrap().lines().find(|l| l.starts_with("VmHWM")).unwrap().split_whitespace().nth(1).unwrap().parse::<u64>().unwrap() / 1024;
  println!("{{\"lang\":\"rust\",\"jobs\":{},\"tok\":{},\"sym\":{},\"bytes\":{},\"cold_ms\":{},\"rss_mb\":{},\"big_mb\":{:.2},\"big_first_ms\":{:.1},\"big_median_ms\":{:.1}}}", jobs, t, y, b, cold.as_millis(), rss, big.len() as f64 / 1e6, first, ts[15]) }
