import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { open, readFile, rm, writeFile } from 'node:fs/promises'
import { dc20, dc40, konica, mi3, pixtura, rollei } from './early-ccd.js'
import { industrial, industrialBars } from './industrial.js'
import { ixpressChart } from './ixpress.js'
import { packEip } from './eip.js'

// Local, optional RAW PIXLS.US fixtures. Keep full-resolution photos out of
// the source tree, the browser distribution, and the default test download.
const directory = process.env.RAW_FIXTURES
const extraDirectory = process.env.RAW_EXTRA_FIXTURES
// Keep the routine offline import check small. The two optional directories
// need just these numbered raw.pixls.us and hash-suffixed RawDB originals.
const smokeFiles = new Set([
  '980.cr2', '8964.cr3', '5147.nef', '865.raf', '241.orf', '7751.dng',
  'sony-ilce-7m4-666b34a5.arw', 'panasonic-dc-s9-7d4641e5.rw2', 'apple-iphone-15-pro-c9c27aaa.dng',
])
const ricohDirectory = process.env.RAW_GR_IV_FIXTURES
const ricohFrames = [
  ['_R000330.DNG', 'GR IV · 18 mm · ƒ/5 · 1/500 s · ISO 100', 6192, 4128],
  ['_R000932.DNG', 'GR IV · 18 mm · ƒ/2.8 · 1/500 s · ISO 400', 6192, 4128],
  ['_R001075.DNG', 'GR IV · 18 mm · ƒ/2.8 · 1/500 s · ISO 3200', 6192, 4128],
  ['_R001301.DNG', 'GR IV · 18 mm · ƒ/3.2 · 1/320 s · ISO 125', 6192, 4128],
  ['_R001349.DNG', 'GR IV · 18 mm · ƒ/2.8 · 1/800 s · ISO 200', 6192, 4128],
]
const galleryDirectory = process.env.RAW_MAVIC_OPPO_FIXTURES
const galleryFrames = [
  ['DJI_0020.DNG', 'L2D-20c · 12 mm · ƒ/2.8 · 1/640 s · ISO 140', 5272, 3948],
  ['DJI_0625.DNG', 'L2D-20c · 12 mm · ƒ/2.8 · 1/1250 s · ISO 100', 5272, 3948],
  ['DJI_20230920101302_0140_D.DNG', 'FC4382 · 19 mm · ƒ/2.8 · 1/800 s · ISO 100', 4024, 3016],
  ['DJI_20230920192444_0076_D.DNG', 'FC4382 · 19 mm · ƒ/2.8 · 1/40 s · ISO 110', 4024, 3016],
  ['IMG20231031184843.dng', 'OPPO Find X6 Pro · 9 mm · ƒ/1.8 · 1/33 s · ISO 320', 4096, 3072],
]
const digicamDirectory = process.env.RAW_DIGICAM_FIXTURES
const metadataDirectory = process.env.RAW_METADATA_FIXTURES
const specialDirectory = process.env.RAW_SPECIAL_FIXTURES
const k25Directory = process.env.RAW_K25_FIXTURES
const lytroDirectory = process.env.RAW_LYTRO_FIXTURES
const smalDirectory = process.env.RAW_SMAL_FIXTURES
const smalScenes = process.env.RAW_SMAL_SCENES
const smalSet = process.env.RAW_SMAL_TEST_SET
const flextightDirectory = process.env.RAW_FLEXTIGHT_FIXTURES
const contaxDirectory = process.env.RAW_CONTAX_FIXTURES
const sbigDirectory = process.env.RAW_SBIG_FIXTURES
const kodakDirectory = process.env.RAW_KODAK_FIXTURES
const konicaDirectory = process.env.RAW_KONICA_FIXTURES
const leafDirectory = process.env.RAW_LEAF_FIXTURES
const phaseDirectory = process.env.RAW_PHASE_FIXTURES
// Optional raw.pixls.us originals for the smaller-memory Phase One paths.
const phaseFrames = [
  ['1291.tif', 'P30 · 80 mm · ƒ/8 · 1/13 s · ISO 100', 6525, 4904],
  ['2021.tif', 'IQ140 · 150 mm · ƒ/16 · 1/125 s · ISO 50', 7320, 5484],
  ['2022.tif', 'IQ140 · 150 mm · ƒ/22 · 1/125 s · ISO 200', 3658, 2740],
  ['4221.tif', 'H 25 · ISO 50', 5455, 4096],
  ['6397.tif', 'P45 · ISO 50', 7245, 5444],
  ['7521.tif', 'P25 · 80 mm · ƒ/6.8 · 1/400 s · ISO 50', 5455, 4096],
  ['4366.iiq', 'P20+ · 80 mm · ƒ/6.8 · 1/125 s · ISO 50', 4093, 4096],
  ['7385.iiq', 'P25+ · 80 mm · ƒ/12 · 1/400 s · ISO 100', 5455, 4096],
  ['7535.iiq', 'P45+ · 80 mm · ƒ/8 · 1/640 s · ISO 50', 7245, 5444],
  ['8010.iiq', 'P40+ · 80 mm · ƒ/7.1 · 1/200 s · ISO 400', 3658, 2740],
  ['2765.iiq', 'P65+ · 80 mm · ƒ/8 · 1/20 s · ISO 200', 8984, 6732],
  ['6395.iiq', 'IQ180 · 1/125 s · ISO 140', 5162, 3878],
  ['4435.iiq', 'IQ150 · 80 mm · ƒ/20 · 1/1600 s · ISO 400', 8280, 6208],
  ['3559.iiq', 'iXM-100 · 80 mm · ƒ/16 · 1/2 s · ISO 100', 11664, 8750],
  ['3695.iiq', 'IQ3 100MP · 80 mm · ƒ/8 · 1/400 s · ISO 50', 11608, 8708],
  ['7878.iiq', 'iXU-RS1000 NIR · 50 mm · ƒ/5.6 · 1/1000 s · ISO 100', 11608, 8708],
]
const leafFrames = [
  ['5b-L_000563.mos', 'Leaf Aptus-II 5 · 240 mm · ƒ/8 · 1/228 s · ISO 50', 5344, 4008],
  ['5c-MDM_00004.mos', 'Leaf Aptus-II 5 · 80 mm · ƒ/18 · 1/81 s · ISO 50', 5344, 4008],
  ['7a-i_apt27a.mos', 'Leaf AFi-II 7 · ƒ/11.3 · 1/203 s · ISO 50', 6666, 4992],
  ['8-Leaf_AII8_00033.mos', 'Leaf Aptus-II 8 · 45 mm · ƒ/14.3 · 1/128 s · ISO 80', 7312, 5474],
  ['8a-Untitled_00031.mos', 'Leaf Aptus-II 8 · 45 mm · ƒ/14.3 · 1/128 s · ISO 80', 7312, 5474],
  ['8b-Leaf_AII8_0012.MOS', 'Leaf Aptus-II 8 · 110 mm · ƒ/10.1 · 1/128 s · ISO 100', 5474, 7312],
  ['10a-0.mos', 'Leaf Aptus-II 10 · 80 mm · ƒ/11.3 · 1/128 s · ISO 80', 9334, 6000],
  ['10R2-L_000069.mos', 'Leaf Aptus-II 10R · 120 mm · ISO 80', 6000, 9334],
  ['10R-Pods_00011.mos', 'Leaf Aptus-II 10R · ISO 80', 9334, 6000],
  ['10R3-15_juni_leaf 0014 1.eip', 'Leaf Aptus-II 10R · ISO 100', 6000, 9334],
  ['12-12_LL__000099.eip', 'Leaf Aptus-II 12 · 150 mm · ƒ/6.3 · 14.3 s · ISO 100', 10320, 7752],
  ['12a-12_LL__000163.eip', 'Leaf Aptus-II 12 · 150 mm · ƒ/11.3 · 1/32 s · ISO 50', 10320, 7752],
  ['12c-0.mos', 'Leaf Aptus-II 12 · 120 mm · ƒ/11.3 · 1/128 s · ISO 80', 10320, 7752],
  ['50-0.IIQ', 'Credo 50 · 28 mm · ƒ/8 · 1/400 s · ISO 400', 8280, 6208],
  ['50-CF000076.eip', 'Credo 50 · 28 mm · ƒ/8 · 1/400 s · ISO 400', 8280, 6208],
  ['60-Frank_Doorhof_Credo_60_1.iiq', 'Credo 60 · 35 mm · ƒ/8 · 1/100 s · ISO 100', 6732, 8984],
  ['80-0.IIQ', 'Credo 80 · 80 mm · ƒ/8 · 1/320 s · ISO 100', 10328, 7760],
  ['80-CF000452.eip', 'Credo 80 · 80 mm · ƒ/8 · 1/320 s · ISO 100', 10328, 7760],
]
const axiomDirectory = process.env.RAW_AXIOM_FIXTURES
const axiomFrames = [
  ['Intern.raw12', 'apertus AXIOM (CMV12000)', 4080, 3072],
  ['IT8Chart15ms.raw12', 'apertus AXIOM (CMV12000)', 4096, 3072],
  ['colorchart_IT8_gainx2_15ms_01.raw12', 'apertus AXIOM (CMV12000)', 4080, 3072],
  ['ssraw1.raw12', 'apertus AXIOM (CMV12000)', 4080, 3072],
  ['ClippedWall.raw12', 'apertus AXIOM (CMV12000)', 4080, 3072],
  ['bubbles.raw12', 'apertus AXIOM Beta (HDMI)', 3840, 2160],
  ['black.raw12', 'apertus AXIOM Beta (HDMI)', 3840, 2160],
  ['test_pattern.raw16', 'apertus AXIOM (test pattern)', 4096, 3072],
  ['scene_daylight_211ms_c2.raw16', 'apertus AXIOM (CMV12000)', 4096, 3072],
]
const cameras = [
  ['131.cr2', 'EOS 7D', 5184, 3456],       // four JPEG components, three slices
  ['980.cr2', 'EOS 5D Mark IV', 6720, 4480], // encoded JPEG line spans two rows
  ['924.nef', 'D300', 4320, 2868],
  ['925.nef', 'D300', 4320, 2868],         // lossy D20
  ['1876.nef', 'D3400', 6016, 4016],       // 12-bit with a split codebook
  ['5147.nef', 'Z 9', 8256, 5504],         // HE*
  ['7767.nef', 'Z50_2', 3712, 3712],       // HE, square crop
  ['3381.nrw', 'P1000', 4624, 3470],
  ['927.nef', 'D300', 4320, 2868],
  ['1117.nef', 'D70s · 35 mm · ƒ/8 · 1/200 s · ISO 200', 3039, 2014],
  ['8563.nef', 'Z fc · 46 mm · ƒ/18 · 4.0 s · ISO 204800', 5600, 3728],
  ['3580.nef', 'Z 6', 6064, 4040],         // padded 14-bit lines
  ['864.raf', 'X-T2', 6000, 4000],         // X-Trans
  ['1371.raf', 'X-A3', 4000, 6000],        // portrait Bayer
  ['1074.dng', 'K-3', 6016, 4000],
  ['1479.dng', 'K-5', 4928, 3264],         // big-endian TIFF
  ['2644.dng', 'X100S', 4896, 3264],       // X-Trans with profile and post-demosaic warp
  ['129.cr2', 'EOS 7D', 2592, 1728],        // sRAW
  ['865.raf', 'X-T2', 6000, 4000],         // compressed X-Trans
  ['2663.cr3', 'EOS M50', 4000, 4000],     // C-RAW, square aspect crop
  ['8964.cr3', 'EOS R6 Mark III', 4320, 2880],
  ['1307.crw', 'EOS D30 · 50 mm · ƒ/1.4 · 1/51 s · ISO 1600', 2160, 1440],
  ['2073.crw', 'PowerShot G1', 2048, 1536],
  ['2889.crw', null, 3112, 2328],          // bzip2-wrapped CHDK
  ['1958.tif', 'EOS-1D', 2496, 1662],
  ['8115.pef', 'GX-1L', 3008, 2008],
  ['241.orf', 'E-P3', 4032, 3024],
  ['7804.ori', 'OM-3', 5184, 3888],
  ['739.rw2', 'DMC-GF6', 4592, 3448],
  ['807.rwl', 'D-LUX', 3088, 3088],
  ['1972.iiq', 'Credo 40', 7320, 5484],
  ['4220.iiq', 'H 25 · ISO 100', 5455, 4096],
  ['931.fff', 'H4D-40', 7304, 5478],
  ['2058.3fr', 'X1D', 8272, 6200],
  ['6756.x3f', 'sd Quattro', 5424, 3616],
  ['837.srw', 'NX1', 6496, 4336],
  ['1347.dcr', 'DCS760C · 24 mm · ƒ/6.3 · 1/160 s · ISO 80', 3032, 2008],
  ['2970.dcr', 'DCS Pro 14N · 24 mm · ƒ/8 · 1/350 s · ISO 200', 4500, 3000],
  ['2573.tif', 'DCS520C · 80 mm · ƒ/7.1 · 1/500 s · ISO 200', 1728, 1152],
  ['2680.erf', 'R-D1', 3008, 2000],
  ['3196.mos', 'Leaf Aptus 22 · 80 mm · ƒ/9.5 · 1/128 s · ISO 25', 5344, 4008],
  ['2338.kdc', 'DC120', 1280, 960],
  ['1826.mrw', 'DYNAX 7D', 3008, 2000],
  ['4510.mdc', 'RD-175', 1534, 986],
  ['6942.sti', 'Sinarback', 4992, 6668],
  ['737.raw', null, 4608, 3456],           // GITUP, headerless
  ['4197.raw', 'RP_ov5647', 2592, 1944],
  ['4445.lri', 'Light L16 · 1/597 s', 4160, 3120],
  ['3497.ari', 'ALEXA Mini · 1/50 s · EI 1280', 3424, 2202],
  ['4140.cam', 'QV-10 series', 320, 240],
  ['4141.cam', 'QV-5000SX', 1280, 960],
  ['7783.dng', 'SM-S901E', 3000, 4000],    // JPEG XL
  ['4264.dng', 'iPhone 12 Pro', 3024, 4032],
  ['7751.dng', 'Pixel 8 Pro', 8144, 6128], // Bayer, warp, as-shot illuminant and SDR look
  ['7319.gpr', 'HERO11 Black', 5568, 4872],
  ['2846.gpr', 'HERO7 Black', 4000, 3000],
  ['3221.sr2', 'DSC-R1', 3925, 2608],
  ['8846.arw', 'ILCE-7M5', 7008, 4672],    // ARW6
  ['6234.arw', 'ILCE-7RM5', 4752, 3168],   // reduced 4:2:0
]

// CC0 captures from RawDB, named with the first eight SHA-256 digits.
const extraCameras = [
  ['apple-iphone-15-pro-c9c27aaa.dng', 'iPhone 15 Pro', 6048, 8064], // JPEG XL VarDCT
  ['apple-iphone-16-pro-max-5a65e5bf.dng', 'iPhone 16 Pro Max', 4032, 3024],
  ['apple-quicktake-100-72ff3de3.qtk', 'Apple QuickTake 100', 320, 240],
  ['apple-quicktake-100-c9fcbed1.qtk', 'Apple QuickTake 100', 640, 480],
  ['apple-quicktake-150-35b5726a.qtk', 'Apple QuickTake 150', 640, 480],
  ['arri-alexa-lf-2ac93aaf.ari', 'Alexa LF Plus W · 100 mm · T1.9 · 1/50 s · EI 400', 3840, 2160],
  ['canon-eos-r5-c-fed7b043.cr3', 'EOS R5 C · 33 mm · ƒ/10 · 1/8000 s · ISO 102400', 8192, 5464],
  ['canon-powershot-a610-30f0b020.crw', null, 2616, 1960],
  ['fujifilm-x-t6-f30d338c.raf', 'X-T6', 7728, 5152],
  ['minolta-dimage-g600-5b91bcfc.mrw', 'DiMAGE G600 · 24 mm', 2816, 2112],
  ['nikon-super-coolscan-5000-ed-95fb0f65.nef', 'SUPER COOLSCAN 5000 ED', 5752, 3946],
  ['nikon-d2hs-d584ab82.nef', 'NIKON D2Hs · 60 mm · ƒ/3.2 · 1/80 s · ISO 640', 2482, 1648],
  ['nikon-d2x-0b56421e.nef', 'NIKON D2X · 48 mm · ƒ/8 · 25.0 s · ISO 100', 4312, 2868],
  ['nikon-d810a-ac066ca4.nef', 'NIKON D810A', 3680, 2456],
  ['nikon-zr-98323423.nef', 'NIKON ZR', 4000, 2672],
  ['nikon-zr-cfb4e5da.nrw', 'NIKON ZR', 4032, 6048],
  ['panasonic-dc-gh5m2-ebb1f5aa.rw2', 'DC-GH5M2', 5184, 3888],
  ['panasonic-dc-s9-7d4641e5.rw2', 'DC-S9', 6000, 4000],
  ['samsung-s24-b94f7017.dng', 'Galaxy S24', 4000, 3000],
  ['samsung-s24-9a4c9e8c.dng', 'Galaxy S24', 5712, 4284],
  ['samsung-s24-5b21c958.dng', 'Galaxy S24', 8160, 6120], // 14-bit LinearRaw in 16-bit Modular
  ['samsung-gx-1s-22063b95.pef', 'GX-1S', 3008, 2008],
  ['sony-ilx-lr1-bc5a6aed.arw', 'ILX-LR1', 9504, 6336],
  ['sony-ilce-6700-3ffccdc3.arw', 'ILCE-6700', 6192, 4128],
  ['sony-ilce-7m4-666b34a5.arw', 'ILCE-7M4', 7008, 4672],
]

const large = [
  ['2153.dng', 'L16', 9280, 6960],          // 402 MB; TIFF directory at the end
  ['3255.arq', 'ILCE-7RM3', 7952, 5304],    // pixel shift, four samples per pixel
  ['4493.raf', 'GFX100S', 11648, 8736],
  ['6567.3fr', 'X2D 100C', 11656, 8742],
  ['3896.iiq', 'IQ4 150MP', 14204, 10652],
  ['7724.rw2', 'DC-S1RM2', 16288, 10848],
]

// Paths are relative to the CC0 digicam_corpus checkout.
const digicam = [
  ['Canon/PowerShot G2/CRW_0304.CRW', 'PowerShot G2', 2272, 1704],
  ['Canon/PowerShot S70/CRW_4201.CRW', 'PowerShot S70', 2304, 3072],
  ['Casio/QV-5000SX/QV-5000_04.cam', 'QV-5000SX', 640, 480],
  ['Kodak/DC50/DC50IMG/DC0008L.KDC', 'DC50 Zoom Camera', 756, 504],
  ['Kodak/DC50/DC50IMG/DC0011M.KDC', 'DC50 Zoom Camera', 756, 504],
  ['Kodak/DC120/DC120IMG/P003911.KDC', 'DC120 ZOOM', 1280, 960],
  ['Nikon/D90/DSC_0004.NEF', 'D90 · 50 mm · ƒ/1.8 · 1/125 s · ISO 159', 4310, 2868],
  ['Olympus/C-5050/PB180002.ORF', 'C5050Z', 2560, 1920],
]

const metadata = [
  ['meta-nikon-d70.nef', 'NIKON D70 · 18 mm · ƒ/3.5 · 1/6400 s · ISO 400', 2014, 3039],
  ['meta-samsung-ek-gn120-galaxy-nx.srw', 'EK-GN120 · 30 mm · ƒ/5 · 1/250 s · ISO 100', 5536, 3696],
  ['meta-samsung-nx1.srw', 'NX1 · 16 mm · ƒ/8 · 1/100 s · ISO 100', 6496, 4336],
]

const dc25 = [
  ['DC0002H.K25', 'KODAK DC25 DIGITAL CAMERA · ƒ/4', 493, 373],
  ['DC0007S.K25', 'KODAK DC25 DIGITAL CAMERA · ƒ/4', 320, 240],
]

const lightFields = [
  ['IMG_0007.lfp', 'Lytro F01 · 6 mm · ƒ/1.9 · 1/250 s · ISO 87', 376, 376],
  ['lytro-illum-raw-sample-image-1-flower.lfr', 'Lytro ILLUM · 15 mm · ƒ/2.1 · 1/56 s · ISO 100', 616, 428],
  ['Cactus.lfr', 'Lytro ILLUM · 14 mm · ƒ/2.1 · 1/38 s · ISO 80', 428, 616],
  ['img00312.lfx', 'Lytro ILLUM · 12 mm · ƒ/2.1 · 1/38 s · ISO 1509', 616, 428],
]

const pv2 = ['IMG_0214.RAW', 'IMG_0230.RAW'].map(name => [name, 'SMaL PV2', 1280, 860])
const segmented = ['IMG_0001.RAW', 'IMG_0004.RAW'].map(name => [name, 'SMaL PV2', 1280, 860])
const pocket = [
  ['hdr06_eyePlate13.raw', 'Fujifilm AXIA eyeplate mega', 640, 480],
  ['6620-T29-I06_FF2_600x800.RAW', 'RadioShack FlatFoto 2', 800, 600],
  ['6620-T29-I06_FF2_sp0043.RAW', 'RadioShack FlatFoto 2', 2048, 1536],
  ['6695-T49-I07_FF3_bi0007.RAW', 'RadioShack FlatFoto 3', 2000, 1500],
  ...['6410-T27-I05_WolfRed_rowmask', '6410-T27-I05_sunnycad', '6430-T27-I05_x_dwhite',
    '6510-T28-I05_CVSBlue_mh0007', '6520-T28-I05_CVSBlue_0006', '6520-T2B-I05_CVSRed_0004',
    '6520-T2F-I08_CVSBlue_0072', '6520-T30-I08_CVSRed_0157'].map(id => [`${id}.RAW`, 'SMaL PV2', 1280, 860]),
]
const scans = [
  ['color_positive.fff', 'Flextight 3F (transparency)', 5269, 4233],
  ['color_negative.fff', 'Flextight 3F (colour negative)', 4877, 4916],
  ['black&white.fff', 'Flextight 3F (monochrome negative)', 3356, 5035],
]
const contaxFrames = [
  ['002332D5.RAW', 'Contax N Digital · 32.8 s · ISO 200', 3008, 2008],
  ['002332S1.RAW', 'Contax N Digital · 121 mm · ƒ/8 · 1/8 s · ISO 50', 3008, 2008],
  ['002332W.RAW', 'Contax N Digital · 121 mm · ƒ/8 · 1/2 s · ISO 25', 3008, 2008],
]
const sbigFrames = [
  ['1620_01.ST6', 'SBIG ST-6 · 1500 mm · ƒ/4.6 · 180.0 s', 372, 283],
  ['P94J3-2.ST6', 'SBIG ST-6 · 1872 mm · ƒ/6.7 · 120.0 s', 375, 284],
  ['4rings.sbig', 'SBIG ST-7 · 2794 mm · ƒ/10.9 · 1500.0 s', 430, 430],
]
const dcsFrames = [
  ['BARN201A.TIF', 'DCS420 · 24 mm · ƒ/11 · 1/250 s · ISO 100', 1532, 1024],
  ['BARN301A.TIF', 'EOSDCS3B · 28 mm · ƒ/18 · 1/200 s · ISO 200', 1276, 1024],
  ['BARN601A.TIF', 'EOSDCS1 · 28 mm · ƒ/14 · 1/100 s · ISO 80', 3068, 2048],
  ['BARN605A.TIF', 'Kodak DCS460M · 46 mm · ƒ/11 · 1/250 s · ISO 100', 3068, 2048],
  ['PROD604A.TIF', 'Kodak DCS465', 3068, 2048],
  ['DCS330.tif', 'DCS330C · 50 mm · ƒ/8 · 1/90 s · ISO 125', 2008, 1504],
  ['DCS620.tif', 'DCS620C · 60 mm · ƒ/8 · 1/250 s · ISO 200', 1728, 1152],
  ['DCS620x.tif', 'DCS620X · 50 mm · ƒ/8 · 1/320 s · ISO 400', 1728, 1152],
  ['DCS720x.dcr', 'DCS720X · 60 mm · ƒ/8 · 1/400 s · ISO 400', 1720, 1160],
  ['DCS760M.dcr', 'DCS760M · 60 mm · ƒ/8 · 1/320 s · ISO 400', 3032, 2008],
  ['DCSProBack645C.dcr', 'ProBack645C · ƒ/4 · 1/250 s · ISO 100', 4072, 4072],
  ['DCSProBack645H.dcr', 'ProBack645H · ƒ/5.6 · 1/100 s · ISO 100', 4072, 4072],
  ['DCSProBack645M.dcr', 'ProBack645M · ƒ/5.6 · 1/125 s · ISO 100', 4072, 4072],
  ['DCSPro14n_3.5MP.dcr', 'DCS Pro 14N · 60 mm · ƒ/5.6 · 1/125 s · ISO 56', 2250, 1500],
  ['DCSPro14nx_6MP.dcr', 'DCS Pro 14nx · 50 mm · ƒ/5.6 · 1/125 s · ISO 160', 3000, 2000],
  ['DCSProSLRn-3.5MP.dcr', 'DCS Pro SLR/n · 50 mm · ƒ/6.7 · 1/90 s · ISO 160', 2250, 1500],
  ['DCSProSLRc-6MP.dcr', 'DCS Pro SLR/c · 50 mm · ƒ/6.3 · 1/125 s · ISO 160', 3000, 2000],
]

if (galleryDirectory) {
  test('OPPO Find X6 Pro keeps the full-size JPEG out of a damaged DNG import', async ({ page }) => {
    test.setTimeout(90000)
    await offline(page)
    const name = 'IMG20231031184843.dng'
    const file = join(galleryDirectory, name)
    await page.setInputFiles('#files', file)
    await expect(page.locator('#dimensions')).toHaveText('4096 × 3072', { timeout: 45000 })
    await page.click('[data-preset=Mono]')
    const buffer = await readFile(file)
    expect(buffer.readUInt16LE(348298)).toBe(9)
    expect(buffer.readUInt16BE(25886659)).toBe(0xffd8)
    // Leave both previews readable and make two RAW rows overlap.
    buffer.writeUInt32LE(buffer.readUInt32LE(348880), 348884)
    await page.setInputFiles('#files', { name: 'broken.dng', mimeType: 'image/x-adobe-dng', buffer })
    await expect(page.locator('#toast')).toContainText('Damaged OPPO Find X6 Pro sensor data')
    await page.reload()
    await expect(page.locator('#filename')).toHaveText(name, { timeout: 45000 })
    await expect(page.locator('#saturation')).toHaveValue('-100')
  })

  // Damage the camera identity and image data independently. The other
  // identity survives, as do the processed previews and the EXIF block.
  for (const [name, model, issue, offset, mask = 1] of [
    ['DJI_0020.DNG', 'L2D-20c', 'strip size', 870],
    ['DJI_0020.DNG', 'L2D-20c', 'model', 1594],
    ['DJI_20230920101302_0140_D.DNG', 'FC4382', 'model', 1644],
    ['DJI_20230920101302_0140_D.DNG', 'FC4382', 'SOI', 738304],
    ['DJI_20230920101302_0140_D.DNG', 'FC4382', 'EOI', 16957252],
    ['DJI_20230920101302_0140_D.DNG', 'FC4382', 'sector fill', 16957253],
    ['IMG20231031184843.dng', 'OPPO Find X6 Pro', 'orientation', 348298],
    ['IMG20231031184843.dng', 'OPPO Find X6 Pro', '10-bit count', 25886655, 4],
  ]) {
    test(`${model} rejects damaged DNG ${issue} offline`, async ({ page }) => {
      await offline(page)
      const buffer = await readFile(join(galleryDirectory, name))
      buffer[offset] ^= mask
      await page.setInputFiles('#files', { name, mimeType: 'image/x-adobe-dng', buffer })
      await expect(page.locator('#toast')).toContainText(`Damaged ${model} sensor data`)
    })
  }
}

if (kodakDirectory) {
  test('offline Kodak DCS keeps a .dcs original when a second DCR has damaged residuals', async ({ page }) => {
    await offline(page)
    const mimeType = 'application/octet-stream'
    const buffer = await readFile(join(kodakDirectory, 'BARN201A.TIF'))
    await page.setInputFiles('#files', { name: 'Original.dcs', mimeType, buffer })
    await expect(page.locator('#dimensions')).toHaveText('1532 × 1024')
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', 'DCS420')
    await page.click('[data-preset=Mono]')
    const damaged = await readFile(join(kodakDirectory, 'DCS720x.dcr'))
    damaged[486912] = 255 // invalid lengths in the first predictive sensor block
    await page.setInputFiles('#files', { name: 'Broken.dcr', mimeType, buffer: damaged })
    await expect(page.locator('#toast')).toContainText('Damaged Kodak DCS sensor data')
    if (process.env.BLOODLIGHT_COMPAT !== '1') {
      for (const name of ['BARN201A.TIF', 'DCS620.tif']) {
        const bytes = await readFile(join(kodakDirectory, name))
        await page.setInputFiles('#files', { name, mimeType: 'image/tiff', buffer: bytes.subarray(0, -1) })
        await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Kodak DCS image')
      }
    }
    await page.reload()
    await expect(page.locator('#filename')).toHaveText('Original.dcs')
    await expect(page.locator('#saturation')).toHaveValue('-100')
  })
}

for (const [name, build, camera, dims, failure] of [
  ['studio.rdc', rollei, 'Rollei RDC (1.3 MP) · 30 mm · ƒ/4.5 · 1/125 s', '1024 × 1280', 'Unsupported or incomplete Rollei RDC'],
  ['serial.dc2', dc20, 'Kodak DC20', '493 × 373', 'Invalid or incomplete Kodak DC2'],
  ['slide.kdc', dc40, 'Kodak DC40', '756 × 504', 'Damaged Kodak KDC sensor data'],
  ['print.PXN', pixtura, 'Logitech FotoMan Pixtura', '756 × 504', 'Damaged FotoMan Pixtura sensor data'],
]) {
  test(`offline early CCD: ${camera} edits, damaged original and full-size export`, async ({ page }) => {
    await offline(page)
    await expect(page.locator('#files')).toHaveAttribute('accept', /\.rdc,\.pxn/)
    const input = { name, mimeType: 'application/octet-stream', buffer: build() }
    await page.setInputFiles('#files', input)
    await expect(page.locator('#dimensions')).toHaveText(dims)
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', camera)
    const patches = await page.locator('#preview').evaluate((canvas, rotated) => {
      const ctx = canvas.getContext('2d')
      return [1/6, 1/2, 5/6].map(pos => [...ctx.getImageData(
        (rotated ? 0.35 : pos) * canvas.width, (rotated ? pos : 0.65) * canvas.height, 1, 1).data])
    }, build === rollei)
    for (const [i, patch] of patches.entries()) {
      expect(patch[3]).toBe(255)
      expect(patch[i]).toBeGreaterThan(80)
      if (build === rollei || build === dc20) {
        expect(patch[i]).toBeGreaterThan(Math.max(patch[(i + 1) % 3], patch[(i + 2) % 3]) + 25)
      }
    }
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await info(page, 'Blood', camera)
    if (build === pixtura || build === dc40) input.buffer.subarray(-200).fill(0)
    else input.buffer = input.buffer.subarray(0, -1)
    await page.setInputFiles('#files', { ...input, name: `broken-${name}` })
    await expect(page.locator('#toast')).toContainText(failure)
    await expect(page.locator('#filename')).toHaveText(name)
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const exportFile = await pending
    await page.setInputFiles('#files', { name: exportFile.suggestedFilename(), mimeType: 'image/jpeg',
      buffer: await readFile(await exportFile.path()) })
    await expect(page.locator('#filename')).toHaveText(exportFile.suggestedFilename())
    await expect(page.locator('#dimensions')).toHaveText(dims)
  })
}

test('offline early CCD: a short transfer cannot replace an open photo', async ({ page }) => {
  await offline(page)
  const current = await page.locator('#filename').textContent()
  for (const [name, magic, message] of [['bad.pxn', 'PXN\0', 'Pixtura'], ['bad.rdc', 'DSC-Img', 'Rollei RDC'],
    ['bad.dc2', '\x01\x20', 'Kodak DC2'], ['empty.pxn', 'PXN\0\0\0\0\0', 'Pixtura']]) {
    await page.setInputFiles('#files', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(magic) })
    await expect(page.locator('#toast')).toContainText(message)
    await expect(page.locator('#filename')).toHaveText(current)
  }
})

test('offline Konica: distinguish a .JPG CCD transfer from a JPEG with identical EXIF and length', async ({ page }) => {
  await offline(page)
  const buffer = konica()
  const mimeType = 'image/jpeg'
  await page.setInputFiles('#files', { name: 'Camera.JPG', mimeType, buffer })
  await expect(page.locator('#dimensions')).toHaveText('2304 × 1704')
  await expect(page.locator('#frame')).toBeVisible()
  await info(page, 'Blood', 'Konica Digital Camera KD-400Z · ISO 100')
  const patches = await page.locator('#preview').evaluate(c => {
    const ctx = c.getContext('2d')
    return [1, 3, 5].map(i => [...ctx.getImageData(c.width * i / 6, c.height / 2, 1, 1).data])
  })
  for (const [i, rgb] of patches.entries()) {
    expect(rgb[i]).toBeGreaterThan(Math.max(rgb[(i + 1) % 3], rgb[(i + 2) % 3]) + 100)
  }
  await page.click('[data-preset=Mono]')
  await page.reload()
  await expect(page.locator('#frame')).toBeVisible()
  await expect(page.locator('#saturation')).toHaveValue('-100')
  await info(page, 'Blood', 'KD-400Z')
  buffer.writeUInt16BE(1024, buffer.length - 2)
  for (const broken of [buffer, buffer.subarray(0, 10000)]) {
    await page.setInputFiles('#files', { name: 'Broken.jpeg', mimeType, buffer: broken })
    await expect(page.locator('#toast')).toContainText('Invalid or incomplete Konica/Minolta CCD transfer')
    await expect(page.locator('#filename')).toHaveText('Camera.JPG')
  }
  await page.click('#export')
  await expect(page.locator('#output-size')).toHaveText('2304 × 1704 px')
  const pending = page.waitForEvent('download')
  await page.click('#download')
  const jpeg = await readFile(await (await pending).path())
  expect(jpeg.readUInt16BE(0)).toBe(0xffd8)
  // Keep the transfer's EXIF but replace its raster with a genuine JPEG.
  buffer.fill(0, 4018)
  jpeg.copy(buffer, 4018, 2)
  await page.setInputFiles('#files', { name: 'Ordinary.jpeg', mimeType, buffer })
  await expect(page.locator('#filename')).toHaveText('Ordinary.jpeg')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Ordinary.jpeg')
  await expect(page.locator('#dimensions')).toHaveText('2304 × 1704')
  await page.click('#info')
  await expect(page.locator('dialog dt:has-text("RAW decoder")')).toHaveCount(0)
})

if (extraDirectory) {
  test('offline DiMAGE G600: reopen a service-mode .jpeg with its saved Blood settings', async ({ page }) => {
    await offline(page)
    const buffer = await readFile(join(extraDirectory, 'minolta-dimage-g600-5b91bcfc.mrw'))
    await page.setInputFiles('#files', { name: 'Service.jpeg', mimeType: 'image/jpeg', buffer })
    await expect(page.locator('#dimensions')).toHaveText('2816 × 2112')
    await info(page, 'Blood', 'DiMAGE G600 · 24 mm · ƒ/4.9 · 1/400 s · ISO 50')
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await info(page, 'Blood', 'DiMAGE G600')
  })
}

if (konicaDirectory) {
  test('offline DiMAGE A200: GBRG RAW, paired JPEG and truncated transfer', async ({ page }) => {
    await offline(page)
    await page.setInputFiles('#files', join(konicaDirectory, 'km154.jpg'))
    await expect(page.locator('#dimensions')).toHaveText('3264 × 2448')
    await page.click('#info')
    await expect(page.locator('dialog dt:has-text("RAW decoder")')).toHaveCount(0)
    await page.keyboard.press('Escape')
    const file = join(konicaDirectory, 'km154.mrw')
    await page.setInputFiles('#files', file)
    await expect(page.locator('#filename')).toHaveText('km154.mrw')
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', 'DiMAGE A200 · 7 mm · ƒ/5.6 · 1/200 s · ISO 50')
    const [r, g, b] = await page.locator('#preview').evaluate(c =>
      [...c.getContext('2d').getImageData(c.width / 2, c.height * 0.15, 1, 1).data])
    expect(b).toBeGreaterThan(g + 30)
    expect(g).toBeGreaterThan(r + 20)
    await page.click('[data-preset=Mono]')
    await page.setInputFiles('#files', { name: 'truncated.mrw', mimeType: 'application/octet-stream',
      buffer: (await readFile(file)).subarray(0, -1) })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Minolta MRW image')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#filename')).toHaveText('km154.mrw')
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await info(page, 'Blood', 'DiMAGE A200')
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('3264 × 2448 px')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    expect((await pending).suggestedFilename()).toBe('km154-edit.jpg')
  })
}

test('offline Xiaomi Mi 3: MIPI and Qualcomm transfers develop to the same photo', async ({ page }) => {
  await offline(page)
  const preview = () => page.locator('#preview').evaluate(canvas => canvas.toDataURL())
  for (const qcom of [false, true]) {
    const name = qcom ? 'qualcomm.raw' : 'mipi.raw'
    await page.setInputFiles('#files', { name, mimeType: 'application/octet-stream', buffer: mi3(qcom) })
    await expect(page.locator('#filename')).toHaveText(name)
    await expect(page.locator('#dimensions')).toHaveText('1976 × 1200')
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', 'Xiaomi Mi 3')
    if (!qcom) {
      await page.click('[data-preset=Mono]')
      await page.reload()
      await expect(page.locator('#frame')).toBeVisible()
      await expect(page.locator('#saturation')).toHaveValue('-100')
    }
  }
  const current = await preview()
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('qualcomm.raw')
  await expect(page.locator('#frame')).toBeVisible()
  expect(await preview()).toEqual(current)
  await page.setInputFiles('#files', { name: 'second.raw', mimeType: 'application/octet-stream', buffer: mi3(false) })
  await expect(page.locator('#filename')).toHaveText('second.raw')
  await expect(page.locator('#frame')).toBeVisible()
  expect(await preview()).toEqual(current)
})

test('offline SBIG mixed rows stretch the saved window and reject a broken record', async ({ page }) => {
  await offline(page)
  await expect(page.locator('#files')).toHaveAttribute('accept', /\.st6,\.st7,\.sbig/)
  const buffer = Buffer.alloc(2048 + 24 * (2 + 65 + 2 + 128))
  buffer.write(['ST-7 Compressed Image', 'File_version = 3', 'Data_version = 1', 'Width = 64',
    'Height = 48', 'Background = 8000', 'Range = 600', 'Exposure = 50', 'X_pixel_size = 0.009',
    'Y_pixel_size = 0.009', 'Focal_length = 20', 'Aperture = 3.141593', 'End', '\x1a'].join('\n\r'))
  let p = 2048
  for (let y = 0; y < 48; y++) {
    p = buffer.writeUInt16LE(y % 2 ? 128 : 65, p)
    for (let x = 0; x < 64; x++) {
      if (y % 2 || !x) p = buffer.writeUInt16LE(7990 + 10 * x, p)
      else buffer[p++] = 10
    }
  }
  const input = { name: 'gradient.ST7', mimeType: 'application/octet-stream', buffer }
  await page.setInputFiles('#files', input)
  await expect(page.locator('#dimensions')).toHaveText('64 × 48')
  await expect(page.locator('#frame')).toBeVisible()
  await info(page, 'Blood', 'SBIG ST-7 · 508 mm · ƒ/10 · 1/2 s')
  const values = await page.locator('#preview').evaluate(c => {
    const ctx = c.getContext('2d')
    return [0, 16, 31, 63].map(x => [...ctx.getImageData(x, 22, 1, 2).data])
  })
  for (const [i, v] of [0, 137, 188, 255].entries()) {
    expect(values[i]).toEqual([v, v, v, 255, v, v, v, 255])
  }
  await page.setInputFiles('#files', { ...input, name: 'short.st7', buffer: buffer.subarray(0, -1) })
  await expect(page.locator('#toast')).toContainText('Unsupported or incomplete SBIG image')
  buffer[2052] = 128 // this row no longer has enough codes for 64 samples
  await page.setInputFiles('#files', { ...input, name: 'broken.sbig' })
  await expect(page.locator('#toast')).toContainText('Damaged SBIG sensor data')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText(input.name)
  await expect(page.locator('#frame')).toBeVisible()
  await info(page, 'Blood', 'SBIG ST-7')
})

// Generate three bands of increasing intensity in native sensor order.
// Include a vertically flipped industrial raster, an odd-sized Casio,
// separate fields of 10-bit complementary sites and a Y/UV/Y transfer.
function diagnosticBars(kind) {
  const vga = kind === 'Kodak'
  const fields = kind === 'Nikon'
  const flip = kind === 'ST'
  const [w, h] = vga ? [640, 480] : fields ? [1305, 968] : flip ? [644, 484] : [1632, 1211]
  const b = Buffer.alloc(vga ? 460800 : fields ? 1581060 : w * h)
  const sensitivity = [[0.04, 0.54, 0.42], [0.26, 0.65, 0.09], [0.32, 0.24, 0.44], [0.06, 0.74, 0.2]]
  for (let y = 0; y < h; y++) {
    const level = 0.28 + 0.6 * y / h
    const row = fields ? (y % 2 * 790528 + Math.floor(y / 2) * 1632) : y * w
    for (let x = 0; x < w; x++) {
      const band = Math.floor(3 * x / w)
      const phase = 2 * (y % 2) + x % 2
      if (fields) {
        const code = Math.round(1000 * level * (0.21 + 0.79 * sensitivity[phase][band]))
        const start = row + Math.floor(10 * x / 8)
        const shift = 6 - 2 * (x % 4)
        b[start] |= code << shift >> 8
        b[start + 1] = code << shift
      } else if (vga) {
        const base = Math.floor(y / 2) * 3 * w
        b[base + y % 2 * 2 * w + x] = Math.round(40 + 155 * level)
        b[base + w + x] = (x % 2 ? [208, 48, 128] : [128, 48, 208])[band]
      } else {
        const color = (flip ? [2, 1, 1, 0] : [0, 1, 1, 2])[phase]
        b[row + x] = (flip ? 16 : 0) + Math.round((color === band ? 238 : 85) * level)
      }
    }
  }
  return b
}

for (const [name, maker, dims, capture] of [
  ['flipped.raw', 'ST Micro STV680 VGA', '644 × 484'],
  ['service.BAY', 'Casio QV-2000UX', '1632 × 1208'],
  ['fields.raw', 'Nikon COOLPIX E900', '1287 × 963'],
  ['chroma.raw', 'Kodak C603 / C643', '640 × 480'],
  ...industrial.map(frame => [frame[0], frame[1], `${frame[0] === 'Snap.RAW12' ? 4080 : frame[2]} × ${frame[3]}`, frame]),
]) {
  test(`offline diagnostic RAW: ${maker} crop, orientation, colour and edits (${name})`, async ({ page }, testInfo) => {
    test.setTimeout(90000)
    await offline(page)
    const buffer = capture ? industrialBars(capture) : diagnosticBars(maker.split(' ')[0])
    const ext = name.split('.').pop().toLowerCase()
    await expect(page.locator('#files')).toHaveAttribute('accept', new RegExp(`\\.${ext}\\b`))
    const load = async filename => {
      // Path uploads avoid the base64 copy of large generated rasters.
      const path = testInfo.outputPath(filename)
      await writeFile(path, buffer)
      await page.setInputFiles('#files', path)
    }
    await load(name)
    await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 20000 })
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', maker)
    const bars = await page.locator('#preview').evaluate(c => {
      const ctx = c.getContext('2d')
      const patch = (band, y) => {
        const { data } = ctx.getImageData((band + 0.5) * c.width / 3, y * c.height, 10, 10)
        return [0, 1, 2].map(k => data.filter((_, i) => i % 4 === k).reduce((a, b) => a + b) / 100)
      }
      return [0, 1, 2].map(band => [patch(band, 0.15), patch(band, 0.85)])
    })
    for (const [i, samples] of bars.entries()) {
      const [dark, light] = maker.startsWith('ST') ? samples.reverse() : samples
      expect(light[i]).toBeGreaterThan(dark[i] + 20)
      if (capture?.[4] === 'mono') expect(Math.max(...light) - Math.min(...light)).toBeLessThan(1)
      else expect(light[i]).toBeGreaterThan(Math.max(...light.filter((_, c) => c !== i)) + 30)
    }
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible({ timeout: 20000 })
    await expect(page.locator('#filename')).toHaveText(name)
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await info(page, 'Blood', maker)
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const file = await pending
    expect((await readFile(await file.path())).length).toBeGreaterThan(2000)
    await page.keyboard.press('Escape')
    if (capture) {
      const reason = ext === 'jai' ? 'Unsupported or incomplete JAI capture'
        : ext === 'raw' ? 'Invalid or unrecognized RAW sensor dump' : 'Unsupported or incomplete AXIOM capture'
      if (ext !== 'raw') {
        await page.setInputFiles('#files', { name: `short.${ext}`, mimeType: 'application/octet-stream',
          buffer: buffer.subarray(0, name === 'Mono.jai' ? 4 : 79) })
        await expect(page.locator('#toast')).toContainText(`short.${ext}: ${reason}`)
      }
      const bad = `damaged.${ext}`
      if (name === 'Bayer.JAI') buffer.writeUInt32LE(1, 52) // Lost packet.
      else if (name === 'Snap.RAW12') buffer.writeUInt16LE(3071, buffer.length - 254)
      else if (name === 'Daylight.raw16') buffer.writeUInt16LE(11, buffer.length - 120) // Subsampling.
      else if (name === 'Frame.raw12') buffer[buffer.length - 3] ^= 2 // Broken counter.
      else if (capture[6]) buffer[buffer.length - 2] ^= 1 // Nonzero low padding.
      else buffer[buffer.length - 1] |= 128 // Exceeds the allowed precision.
      await load(bad)
      await expect(page.locator('#toast')).toContainText(`${bad}: ${reason}`, { timeout: 15000 })
      await rm(testInfo.outputPath(bad))
    }
    buffer.fill(0)
    await load('blank.raw')
    await expect(page.locator('#toast')).toContainText('0 imported, 1 failed. blank.raw:', { timeout: 15000 })
    await expect(page.locator('#filename')).toHaveText(name)
    await expect(page.locator('#strip button')).toHaveCount(13)
  })
}

test('offline Contax N Digital crops the masked row, applies recorded WB and rejects damaged originals', async ({ page }) => {
  await offline(page)
  const buffer = Buffer.alloc(2048 + 3072 * 2048 * 3 / 2, 255)
  buffer.fill(0, 0, 2048)
  Buffer.from('2004:01:01 12:00:00 KYOCERA\0\0\0\0N DIGITAL\0\0Ver. 1.07\0').reverse().copy(buffer)
  ;[13, 56, 128, 64, 64, 96].forEach((v, i) => buffer.writeUInt32BE(v, 52 + 4 * i))
  buffer.writeUInt32BE(48, 88)
  buffer.writeUInt32BE(55, 112)
  buffer.write('BR', 120)
  for (let row = 20; row < 2028; row++) {
    // BGGR. Equal balanced measurements (1200) in the active rectangle.
    const offset = 2048 + row * 4608 + 48
    const pair = row % 2 ? [0x4b, 0x02, 0x58] : [0x32, 0x04, 0xb0]
    buffer.fill(Buffer.from(pair), offset, offset + 4512)
  }
  const input = { name: 'neutral.RAW', mimeType: 'application/octet-stream', buffer }
  await page.setInputFiles('#files', input)
  await expect(page.locator('#dimensions')).toHaveText('3008 × 2008')
  await expect(page.locator('#frame')).toBeVisible()
  await info(page, 'Blood', 'Contax N Digital · 55 mm · ƒ/8 · 1/125 s · ISO 100')
  const bounds = await page.locator('#preview').evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    let min = 255, max = 0
    for (let i = 0; i < data.length; i += 4) {
      min = Math.min(min, data[i], data[i + 1], data[i + 2])
      max = Math.max(max, data[i], data[i + 1], data[i + 2])
    }
    return [min, max]
  })
  expect(bounds[0]).toBeGreaterThan(238)
  expect(bounds[1]).toBeLessThan(249)
  await page.setInputFiles('#files', { ...input, name: 'short.raw', buffer: buffer.subarray(0, -4608) })
  await expect(page.locator('#toast')).toContainText('Invalid or incomplete Contax N Digital RAW')
  buffer.writeUInt32BE(0, 68)
  await page.setInputFiles('#files', { ...input, name: 'bad-wb.raw' })
  await expect(page.locator('#toast')).toContainText('Invalid or incomplete Contax N Digital RAW')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('neutral.RAW')
  await expect(page.locator('#frame')).toBeVisible()
  await expect(page.locator('#strip')).not.toContainText(/short\.raw|bad-wb\.raw/)
})

if (smalDirectory) {
  test('offline SMaL rejects truncated and damaged arithmetic data without saving a photo', async ({ page }) => {
    await offline(page)
    const original = await page.locator('#filename').textContent()
    const buffer = await readFile(join(smalDirectory, pv2[0][0]))
    const damaged = { name: 'broken.RAW', mimeType: 'application/octet-stream', buffer }
    await page.setInputFiles('#files', { ...damaged, buffer: buffer.subarray(0, -8) })
    await expect(page.locator('#toast')).toContainText('Incomplete SMaL PV2 capture')
    buffer.writeUInt16BE(0xffff, 201) // Impossible carry before the start.
    await page.setInputFiles('#files', damaged)
    await expect(page.locator('#toast')).toContainText('Damaged SMaL PV2 sensor data')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#filename')).toHaveText(original)
    await expect(page.locator('#strip')).not.toContainText('broken.RAW')
  })
}

if (smalScenes) {
  test('offline SMaL PV2: a bad restart cannot replace the saved photograph', async ({ page }) => {
    await offline(page)
    await page.setInputFiles('#files', join(smalScenes, 'IMG_0001.RAW'))
    await expect(page.locator('#dimensions')).toHaveText('1280 × 860')
    await page.click('[data-preset=Mono]')
    const buffer = await readFile(join(smalScenes, 'IMG_0004.RAW'))
    const damaged = { name: 'broken.RAW', mimeType: 'application/octet-stream', buffer }
    const last = buffer.readUInt32LE(buffer.length - 4)
    buffer.writeUInt16BE(0xffff, 157 + last)
    await page.setInputFiles('#files', damaged)
    await expect(page.locator('#toast')).toContainText('Damaged SMaL PV2 sensor data')
    buffer.writeUInt32LE(0, buffer.length - 4)
    await page.setInputFiles('#files', damaged)
    await expect(page.locator('#toast')).toContainText('Incomplete SMaL PV2 capture')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#filename')).toHaveText('IMG_0001.RAW')
    await expect(page.locator('#saturation')).toHaveValue('-100')
  })
}

if (smalSet) {
  test('offline SMaL: invalid guard rows, masks and thumbnail offsets cannot replace a saved edit', async ({ page }) => {
    await offline(page)
    await page.setInputFiles('#files', join(smalSet, pocket[2][0]))
    await expect(page.locator('#dimensions')).toHaveText('2048 × 1536')
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('[data-preset=Mono]')
    const bad = async (buffer, message) => {
      await page.setInputFiles('#files', { name: 'Incomplete.RAW', mimeType: 'application/octet-stream', buffer })
      await expect(page.locator('#toast')).toContainText(message)
      await expect(page.locator('#filename')).toHaveText(pocket[2][0])
    }
    const eye = await readFile(join(smalSet, pocket[0][0]))
    await bad(eye.subarray(0, -1024), 'Incomplete SMaL eyeplate')
    eye.writeUInt32LE(eye.length - 1024, 8)
    await bad(eye.subarray(0, -1024), 'Damaged SMaL eyeplate')
    const ff = await readFile(join(smalSet, pocket[3][0]))
    ff.writeUInt32LE(ff.readUInt32LE(67), 79)
    await bad(ff, 'Incomplete SMaL FlatFoto')
    const pv = await readFile(join(smalSet, '6520-T28-I05_CVSBlue_0006.RAW'))
    pv[78] = 0xaa
    await bad(pv, 'Incomplete SMaL PV2')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#filename')).toHaveText(pocket[2][0])
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await expect(page.locator('#count')).toHaveText('1 / 13')
  })
}

if (flextightDirectory) {
  test('offline Flextight rejects incomplete scans without opening a preview', async ({ page }) => {
    await offline(page)
    const original = await page.locator('#filename').textContent()
    // Read just the directory, history and the beginning of the main strip.
    const input = await page.evaluateHandle(() => {
      const el = document.createElement('input')
      el.type = 'file'
      return el
    })
    await input.setInputFiles(join(flextightDirectory, scans[0][0]))
    await input.evaluate(el => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([el.files[0].slice(0, 610000)], 'truncated.FFF'))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
    })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Flextight 3F scan')
    await expect(page.locator('#filename')).toHaveText(original)
  })
}

if (lytroDirectory) {
  test('offline Lytro rejects a processed stack and damaged RAW without adding either to the library', async ({ page }) => {
    await offline(page)
    await expect(page.locator('#files')).toHaveAttribute('accept', /\.lfp,\.lfr,\.lfx/)
    const original = await page.locator('#filename').textContent()
    await page.setInputFiles('#files', join(lytroDirectory, 'IMG_0007-stk.lfp'))
    await expect(page.locator('#toast')).toContainText('0 imported, 1 failed')
    await expect(page.locator('#toast')).toContainText('original Lytro RAW capture')
    const buffer = await readFile(join(lytroDirectory, 'IMG_0007.lfp'))
    buffer[4096] ^= 1
    await page.setInputFiles('#files', { name: 'damaged.LFP', mimeType: 'application/octet-stream', buffer })
    await expect(page.locator('#toast')).toContainText('Damaged Lytro sensor')
    await expect(page.locator('#filename')).toHaveText(original)
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#filename')).toHaveText(original)
  })
}

if (k25Directory) {
  test('offline Kodak DC25 sensor transfers match their K25 photographs', async ({ page }) => {
    await offline(page)
    const view = () => page.locator('#preview').evaluate(c => c.toDataURL())
    for (const [name, model, w, h] of dc25) {
      const path = join(k25Directory, name)
      await page.setInputFiles('#files', path)
      await expect(page.locator('#filename')).toHaveText(name)
      await expect(page.locator('#frame')).toBeVisible()
      await info(page, 'Blood', model)
      const reference = await view()
      const buffer = (await readFile(path)).subarray(15424)
      const transfer = name.replace('.K25', '.dc2')
      await page.setInputFiles('#files', { name: transfer, mimeType: 'application/octet-stream', buffer })
      await expect(page.locator('#filename')).toHaveText(transfer)
      await expect(page.locator('#frame')).toBeVisible()
      await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`)
      await info(page, 'Blood', 'Kodak DC25')
      expect(await view()).toEqual(reference)
    }
  })
}

// RawDB issue and DNG-compression sets, with their original filenames.
const special = [
  ['16bit_bigend.dng', 'OpticFilm 8200i', 2508, 1680],
  ['silverfast_scan.dng', 'GW690 III', 3259, 4695],
  ['dnglab_354.dng', 'Blackmagic Pocket Cinema Camera', 1920, 1080],
  ['dnglab-issue-807_embedded_original.dng', 'Canon EOS 40D', 3888, 2592],
  ['Canon_EOS_R6M2_CRAW_ISO_25600.CR3', 'Canon EOS R6m2 · 24 mm · ƒ/5.6 · 1/60 s · ISO 25600', 6000, 4000],
  ['_MGC9382.CR3', 'Canon EOS R5 · 840 mm', 8192, 5464],
  ['origin.CR3', 'EOS R5 Mark II', 8192, 5464],
  ['DSC_9960.NEF', 'NIKON D780 · 200 mm · ƒ/11 · 1/125 s · ISO 100', 6064, 4040],
  ['Nikon_Z6_7Artisans_18mm_1_5-6_ISO100_sample_raw.NEF', 'NIKON Z 6', 6064, 4040],
  ...['lossy', 'lossless'].flatMap(mode => ['mosaic', 'linear'].map(kind =>
    [`dng_jpegxl_${mode}_16bit_${kind}_tiles.dng`, 'EOS R5 Mark II', 8192, 5464])),
  ['HDR_DNG17_FLOAT16_JXL_TILES_1.dng', 'ILCE-6400 · 40 mm · ƒ/13', 6000, 4000],
  ['HDR_DNG17_FLOAT16_JXL_TILES_2.dng', 'ILCE-6400 · 135 mm · ƒ/5.6', 6000, 4000],
]

// SHA-256 of the full-resolution transparency SubIFD from tifffile. A
// resized preview blends the first few rows of the second merge together.
const hdrMasks = {
  'HDR_DNG17_FLOAT16_JXL_TILES_1.dng': 'fef8e85000b37ad13a64a0488a1c45777ec939b228af5009baa685896c14e53c',
  'HDR_DNG17_FLOAT16_JXL_TILES_2.dng': '08f0f36b6459957fe502da3fb781c3faccd23a9c53ac3470093543028a912a3c',
}

async function checkPng(page, download, expected) {
  // Read the downloaded file directly, avoiding a transfer of the full
  // image through the test protocol. Drop the same file back into the app.
  const input = await page.evaluateHandle(() => {
    const el = document.createElement('input')
    el.type = 'file'
    el.hidden = true
    document.body.append(el)
    return el
  })
  await input.setInputFiles(await download.path())
  const hash = await input.evaluate(async (el, name) => {
    const file = new File([el.files[0]], name, { type: 'image/png' })
    el.remove()
    const bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const alpha = new Uint8Array(width * height)
    for (let y = 0; y < height; y += 128) {
      const pixels = ctx.getImageData(0, y, width, Math.min(128, height - y)).data
      for (let i = 0; i < pixels.length; i += 4) alpha[y * width + i / 4] = pixels[i + 3]
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', alpha))
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(file)
    window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
    return [...digest].map(v => v.toString(16).padStart(2, '0')).join('')
  }, download.suggestedFilename())
  expect(hash).toBe(expected)
  await expect(page.locator('#filename')).toHaveText(download.suggestedFilename(), { timeout: 15000 })
  await expect(page.locator('#frame')).toBeVisible()
}

async function offline(page) {
  await page.goto('/')
  await expect(page.locator('#frame')).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
  })
  await page.context().setOffline(true)
}

async function info(page, decoder, camera) {
  await page.click('#info')
  await expect(page.locator('dialog dt:has-text("RAW decoder") + dd')).toHaveText(decoder)
  if (camera) await expect(page.locator('dialog dt:text-is("Camera") + dd')).toContainText(camera)
  await page.keyboard.press('Escape')
}

test('offline Sinar IA keeps the full sensor and ignores the thumbnail and calibration paths', async ({ page }, testInfo) => {
  test.setTimeout(90000)
  await offline(page)
  await expect(page.locator('#files')).toHaveAttribute('accept', /\.ia\b/)
  await expect(page.locator('#files')).toHaveAttribute('accept', /\.cs1\b/)
  const w = 4008, h = 5344, start = 525312
  const b = Buffer.alloc(start + w * h * 2)
  b.write('PWAD')
  b.writeUInt32LE(3, 4)
  b.writeUInt32LE(12, 8)
  for (const [p, name, offset, size] of [[12, 'THUMB', 1024, 524288], [28, 'RAW0', start, w * h * 2],
    [44, 'META', 512, 480]]) {
    b.writeUInt32LE(offset, p)
    b.writeUInt32LE(size, p + 4)
    b.write(name, p + 8)
  }
  b.write('Sinar Hy6', 532)
  b.write('e22-00-0000', 784)
  b.write('/EXAMPLE.EMO/00000001.BR', 620)
  for (const [p, value] of [[512, 19], [514, 480], [596, w], [598, h], [600, 14], [604, 334], [606, 445],
    [616, 38500], [764, 200], [864, 724]]) b.writeUInt16LE(value, p)
  b.writeUInt32LE(80000, 868)
  b.fill(255, 1024, start)
  const sensor = new Uint16Array(b.buffer, b.byteOffset + start, w * h)
  for (let y = 0; y < h; y++) {
    const band = Math.floor(3 * y / h)
    for (let x = 0; x < w; x++) sensor[w*y + x] = x%2 + y%2 === band ? 10500 : 1600
  }
  const path = testInfo.outputPath('Hy6.IA')
  const bad = testInfo.outputPath('Damaged.ia')
  try {
    await writeFile(path, b)
    await page.setInputFiles('#files', path)
    await expect(page.locator('#dimensions')).toHaveText('5344 × 4008', { timeout: 20000 })
    await expect(page.locator('#frame')).toBeVisible()
    await info(page, 'Blood', 'Sinar eMotion 22 · 80 mm · ƒ/2.8 · 1/26 s · ISO 200')
    const colors = await page.locator('#preview').evaluate(c =>
      [1, 3, 5].map(i => [...c.getContext('2d').getImageData(c.width*i/6, c.height/2, 1, 1).data]))
    for (const [k, rgb] of colors.entries()) {
      expect(rgb[k]).toBeGreaterThan(Math.max(rgb[(k+1)%3], rgb[(k+2)%3]) + 85)
    }
    await page.click('[data-preset=Mono]')
    await page.setInputFiles('#files', { name: 'short.ia', buffer: b.subarray(0, 65536), mimeType: 'application/octet-stream' })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Sinar IA capture')
    b.writeUInt16LE(0x4000, b.length - 2)
    await writeFile(bad, b)
    await page.setInputFiles('#files', bad)
    await expect(page.locator('#toast')).toContainText('Damaged Sinar IA sensor data')
    await page.reload()
    await expect(page.locator('#filename')).toHaveText('Hy6.IA')
    await expect(page.locator('#frame')).toBeVisible({ timeout: 20000 })
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('5344 × 4008 px')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    expect((await pending).suggestedFilename()).toBe('Hy6-edit.jpg')
  } finally {
    await Promise.all([path, bad].map(file => rm(file, { force: true })))
  }
})

for (const mode of ['Bayer', 'RGB', ...(process.env.RAW_IXPRESS_LARGE ? ['4xRes'] : [])]) {
  test(`offline Imacon Ixpress ${mode} keeps orientation, edits and the full image`, async ({ page }, testInfo) => {
    test.setTimeout(150000)
    await offline(page)
    const large = mode === '4xRes'
    const name = `Ixpress-${mode}.fff`
    const path = testInfo.outputPath(name)
    try {
      const { header, width, height } = await ixpressChart(path, mode !== 'Bayer', large)
      const dimensions = `${width} × ${height}`
      await page.setInputFiles('#files', path)
      await expect(page.locator('#dimensions')).toHaveText(dimensions, { timeout: 45000 })
      await expect(page.locator('#frame')).toBeVisible()
      const maker = `Imacon Ixpress (${large ? '88 MP RGB' : '22 MP'})`
      await info(page, 'Blood', maker)
      const colors = await page.locator('#preview').evaluate(c =>
        [1, 3, 5].map(i => [...c.getContext('2d').getImageData(c.width*i/6, c.height/2, 1, 1).data]))
      for (const [k, rgb] of colors.entries()) {
        expect(rgb[k]).toBeGreaterThan(Math.max(rgb[(k+1)%3], rgb[(k+2)%3]) + 90)
      }
      await page.click('[data-preset=Mono]')
      await page.setInputFiles('#files', { name: 'short.fff', buffer: header, mimeType: 'application/octet-stream' })
      await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Imacon Ixpress FFF')
      await expect(page.locator('#strip button')).toHaveCount(13)
      await page.reload()
      await expect(page.locator('#filename')).toHaveText(name, { timeout: 45000 })
      await expect(page.locator('#frame')).toBeVisible({ timeout: 45000 })
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await info(page, 'Blood', maker)
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${dimensions} px`)
      const pending = page.waitForEvent('download', { timeout: 60000 })
      await page.click('#download')
      expect((await pending).suggestedFilename()).toBe(`Ixpress-${mode}-edit.jpg`)
    } finally {
      await rm(path, { force: true })
    }
  })
}

if (process.env.RAW_H6D_FIXTURE) {
  // Original manufacturer sample. Keep at most one on disk, including
  // during negative tests: a sparse file needs only the TIFF and SOF3.
  const path = process.env.RAW_H6D_FIXTURE
  test('offline H6D multi-shot rejects corrupt entropy and mismatched sensor headers', async ({ page }, testInfo) => {
    test.setTimeout(60000)
    await offline(page)
    const src = await open(path, 'r')
    const name = testInfo.outputPath('Damaged.fff')
    const out = await open(name, 'wx')
    try {
      const header = Buffer.alloc(262144), stream = Buffer.alloc(78)
      await src.read(header, 0, header.length, 0)
      const start = header.readUInt32BE(594)
      await src.read(stream, 0, stream.length, start)
      await out.truncate((await src.stat()).size)
      await out.write(header, 0, header.length, 0)
      await out.write(stream, 0, stream.length, start)
      await page.setInputFiles('#files', name)
      await expect(page.locator('#toast')).toContainText('Damaged Hasselblad multi-shot FFF data', { timeout: 15000 })
      header.writeUInt16BE(5, 606)
      await out.write(header, 0, header.length, 0)
      await page.setInputFiles('#files', name)
      await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Hasselblad multi-shot FFF')
      await expect(page.locator('#filename')).toHaveText('Braies.jpg')
      await expect(page.locator('#count')).toHaveText('1 / 12')
    } finally {
      await src.close()
      await out.close()
      await rm(name, { force: true })
    }
  })

  test('offline H6D multi-shot saves a chosen exposure, independent edits and a full-size export', async ({ page }) => {
    test.setTimeout(540000)
    await offline(page)
    await page.setInputFiles('#files', path)
    const wait = { timeout: 105000 }
    await expect(page.locator('#dimensions')).toHaveText('8700 × 11600', wait)
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#preview')).toHaveAttribute('height', '1920')
    await page.click('[data-preset=Mono]')
    await page.click('#info')
    await expect(page.locator('dialog dt:has-text("RAW decoder") + dd')).toHaveText('Blood')
    await expect(page.locator('dialog')).toContainText('Hasselblad H6D-100cMS · 120 mm · ƒ/16 · 1/60 s · ISO 100')
    const picker = page.getByRole('combobox', { name: 'Multi-shot frame' })
    const preview = page.locator('.burst-picker canvas')
    const action = page.getByRole('button', { name: 'Create frame copy' })
    await expect(picker.locator('option')).toHaveCount(6)
    await expect(action).toBeDisabled()
    await expect(preview).toHaveAccessibleName('RAW preview of frame 1')
    const first = await preview.evaluate(c => c.toDataURL().slice(-8192))
    await picker.selectOption('5')
    await expect(preview).toHaveAccessibleName('RAW preview of frame 6', wait)
    const last = await preview.evaluate(c => c.toDataURL().slice(-8192))
    expect(last).not.toBe(first)
    await action.click()
    await expect(page.locator('#filename')).toHaveText(/ \(Frame 6\)\.fff$/i, wait)
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await expect(page.locator('#count')).toHaveText('1 / 14')
    await page.reload()
    await expect(page.locator('#dimensions')).toHaveText('8700 × 11600', wait)
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await page.click('#info')
    await expect(picker).toHaveValue('5')
    await expect(preview).toHaveAccessibleName('RAW preview of frame 6')
    expect(await preview.evaluate(c => c.toDataURL().slice(-8192))).toBe(last)
    await page.keyboard.press('Escape')
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('8700 × 11600 px')
    const pending = page.waitForEvent('download', wait)
    await page.click('#download')
    const download = await pending
    expect(download.suggestedFilename()).toMatch(/ \(Frame 6\)-edit\.jpg$/i)
    const jpg = await readFile(await download.path())
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]))
    expect(sof).toBeGreaterThan(0)
    expect([jpg.readUInt16BE(sof + 7), jpg.readUInt16BE(sof + 5)]).toEqual([8700, 11600])
    await download.delete()
  })
}

// The originals are optional local inputs. Each holds a single Bayer
// mosaic assembled by the camera and smaller JPEG previews.
for (const [path, camera, point] of [
  [process.env.RAW_SL2_FIXTURE, 'LEICA SL2 · ƒ/9.5 · 1/4 s · ISO 400', [57, 18]],
  [process.env.RAW_S1R_FIXTURE, 'DC-S1R · 146 mm · ƒ/8 · 1/100 s · ISO 100', [40, 9]],
]) {
  if (!path) continue
  test(`offline 187 MP ${camera.split(' · ')[0]} develops, reloads and exports the full crop`, async ({ page }) => {
    test.setTimeout(210000)
    const wait = { timeout: 80000 }
    await offline(page)
    await page.setInputFiles('#files', path)
    await expect(page.locator('#dimensions')).toHaveText('16736 × 11168', wait)
    await expect(page.locator('#frame')).toBeVisible(wait)
    await info(page, 'Blood', camera)
    const sample = () => page.locator('#preview').evaluate((c, [x, y]) => {
      const a = c.getContext('2d').getImageData(c.width * x / 96, c.height * y / 64, 20, 20).data
      const rgb = [0, 0, 0]
      for (let i = 0; i < a.length; i += 4) {
        for (let k = 0; k < 3; k++) rgb[k] += a[i + k] / 400
      }
      return rgb
    }, point)
    const [red, , blue] = await sample()
    expect(red).toBeGreaterThan(blue + 95)
    await page.click('[data-preset=Mono]')
    const header = Buffer.alloc(262144)
    const file = await open(path, 'r')
    try {
      await file.read(header, 0, header.length, 0)
    } finally {
      await file.close()
    }
    await page.setInputFiles('#files', {
      name: `truncated.${path.split('.').pop()}`, buffer: header, mimeType: 'application/octet-stream',
    })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete high-resolution RAW')
    await expect(page.locator('#strip button')).toHaveCount(13)
    await page.reload()
    await expect(page.locator('#dimensions')).toHaveText('16736 × 11168', wait)
    await expect(page.locator('#frame')).toBeVisible(wait)
    await expect(page.locator('#saturation')).toHaveValue('-100')
    const gray = await sample()
    expect(Math.max(...gray) - Math.min(...gray)).toBeLessThan(1)
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('16736 × 11168 px')
    const pending = page.waitForEvent('download', wait)
    await page.click('#download')
    const download = await pending
    const jpg = await readFile(await download.path())
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]))
    expect(sof).toBeGreaterThan(0)
    expect([jpg.readUInt16BE(sof + 7), jpg.readUInt16BE(sof + 5)]).toEqual([16736, 11168])
    await download.delete()
  })
}

if (process.env.RAW_NEFX_FIXTURES) {
  // A 16-exposure composite from aaron-rust/hdr-sample-images (CC0).
  test('offline Nikon Z 8 NEFX develops the merged RGB strip, persists and exports', async ({ page }) => {
    test.setTimeout(180000)
    await offline(page)
    await page.setInputFiles('#files', join(process.env.RAW_NEFX_FIXTURES, '01_town.NEFX'))
    await expect(page.locator('#dimensions')).toHaveText('16512 × 11008', { timeout: 70000 })
    await expect(page.locator('#preview')).toHaveAttribute('width', '1920')
    await info(page, 'Blood', 'NIKON Z 8 · 50 mm · ƒ/8 · 1/80 s · ISO 400')
    const samples = () => page.locator('#preview').evaluate(c => {
      const ctx = c.getContext('2d')
      return [[300, 125], [200, 680], [960, 1250]].map(([x, y]) => {
        const a = ctx.getImageData(x, y, 12, 12).data
        const rgb = [0, 0, 0]
        for (let i = 0; i < a.length; i += 4) {
          for (let j = 0; j < 3; j++) rgb[j] += a[i + j] / 144
        }
        return rgb
      })
    })
    const [sky, field, foreground] = await samples()
    expect(sky[2]).toBeGreaterThan(190)
    expect(sky[2]).toBeGreaterThan(sky[0] + 10)
    expect(field[1]).toBeGreaterThan(field[2] + 30)
    expect(foreground[1]).toBeGreaterThan(55)
    expect(foreground[1]).toBeLessThan(170)
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#dimensions')).toHaveText('16512 × 11008', { timeout: 70000 })
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await expect(page.locator('#frame')).toBeVisible()
    for (const rgb of await samples()) expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(1)
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('16512 × 11008 px')
    await page.selectOption('#size', '1200')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const result = await pending
    expect(result.suggestedFilename()).toBe('01_town-edit.jpg')
    expect((await readFile(await result.path())).length).toBeGreaterThan(50000)
  })
}

if (process.env.RAW_RED_FIXTURES) {
  // John Beale's early RED ONE camera tests. These remain local inputs.
  test('a damaged RED ONE record cannot replace a saved frame or produce a copy', async ({ page }) => {
    const buffer = await readFile(join(process.env.RAW_RED_FIXTURES, 'build-12_2k-Dark-4200k-1-3.R3D'))
    const last = buffer.readUInt32BE(buffer.length - 2104 + 8 + 22 * 4)
    buffer.writeUInt32BE(22, last + 12) // Claims to be the previous frame.
    await offline(page)
    await page.setInputFiles('#files', { name: 'Damaged.R3D', mimeType: 'application/octet-stream', buffer })
    await expect(page.locator('#dimensions')).toHaveText('2048 × 1152', { timeout: 15000 })
    await page.click('#info')
    await page.getByRole('combobox', { name: 'Clip frame' }).selectOption('22')
    await expect(page.locator('dialog [role=status]')).toContainText('Preview unavailable for frame 23')
    await page.getByRole('button', { name: 'Create frame copy' }).click()
    await expect(page.locator('#toast')).toContainText('No copy created')
    await page.reload()
    await expect(page.locator('#filename')).toHaveText('Damaged.R3D')
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('#info')
    await expect(page.getByRole('combobox', { name: 'Clip frame' })).toHaveValue('0')
  })
  for (const [name, frames, width] of [
    ['build-12_2k-Dark-4200k-1-3.R3D', 23, 2048],
    ['build-12_2k-Dark-5600k-1-1.R3D', 24, 2048],
    ['build-12_4k-ColorDots-T8-1-21-1.R3D', 10, 4096],
  ]) {
    test(`offline RED ONE still selection (${name})`, async ({ page }) => {
      test.setTimeout(90000)
      const dims = `${width} × ${width * 9 / 16}`
      const copy = name.replace('.R3D', ` (Frame ${frames}).R3D`)
      await offline(page)
      await expect(page.locator('#files')).toHaveAttribute('accept', /\.r3d\b/)
      await page.setInputFiles('#files', join(process.env.RAW_RED_FIXTURES, name))
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 15000 })
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText('RED ONE · 1/48 s')
      await expect(page.locator('dialog dt:has-text("RAW decoder") + dd')).toHaveText('Blood')
      const picker = page.getByRole('combobox', { name: 'Clip frame' })
      const canvas = page.locator('.burst-picker canvas')
      await expect(picker.locator('option')).toHaveCount(frames)
      await expect(canvas).toHaveAccessibleName('RAW preview of frame 1')
      await expect(canvas).toHaveAttribute('width', '800')
      const first = await canvas.evaluate(c => c.toDataURL().slice(-8192))
      await picker.selectOption(String(frames - 1))
      await expect(canvas).toHaveAccessibleName(`RAW preview of frame ${frames}`, { timeout: 15000 })
      const last = await canvas.evaluate(c => c.toDataURL().slice(-8192))
      expect(last).not.toEqual(first)
      if (width === 4096) {
        const patches = await canvas.evaluate(c => [240, 287, 344, 385, 439, 482, 534].map(x => {
          const values = c.getContext('2d').getImageData(x - 4, 285, 9, 9).data
          const avg = [0, 0, 0]
          for (let i = 0; i < values.length; i += 4) {
            for (let j = 0; j < 3; j++) avg[j] += values[i + j] / 81
          }
          return avg
        }))
        const [red, white, green, blue, cyan, magenta, yellow] = patches
        expect(Math.min(...white)).toBeGreaterThan(210)
        expect(Math.max(...white) - Math.min(...white)).toBeLessThan(6)
        expect(red[0]).toBeGreaterThan(Math.max(red[1], red[2]) + 90)
        expect(green[1]).toBeGreaterThan(Math.max(green[0], green[2]) + 20)
        expect(blue[2]).toBeGreaterThan(Math.max(blue[0], blue[1]) + 90)
        expect(Math.min(cyan[1], cyan[2])).toBeGreaterThan(cyan[0] + 90)
        expect(Math.min(magenta[0], magenta[2])).toBeGreaterThan(magenta[1] + 70)
        expect(Math.min(yellow[0], yellow[1])).toBeGreaterThan(yellow[2] + 90)
      }
      await page.getByRole('button', { name: 'Create frame copy' }).click()
      await expect(page.locator('#filename')).toHaveText(copy, { timeout: 15000 })
      await page.click('[data-preset=Mono]')
      await page.reload()
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 15000 })
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#info')
      await expect(picker).toHaveValue(String(frames - 1))
      await expect(canvas).toHaveAccessibleName(`RAW preview of frame ${frames}`)
      expect(await canvas.evaluate(c => c.toDataURL().slice(-8192))).toEqual(last)
      await page.keyboard.press('Escape')
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
      await page.selectOption('#size', '1200')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      expect((await pending).suggestedFilename()).toBe(copy.replace('.R3D', '-edit.jpg'))
    })
  }
}

if (process.env.RAW_NEV_FIXTURES) {
  test('offline Nikon N-RAW keeps the last still, exposure and original edits', async ({ page }) => {
    test.setTimeout(150000)
    const name = 'Z_8_HighLight_4K24p_NLog.NEV'
    const path = join(process.env.RAW_NEV_FIXTURES, name)
    const copy = name.replace('.NEV', ' (Frame 252).NEV')
    const exposure = '85 mm · ƒ/2.8 · 1/45 s · ISO 800'
    const dims = '4128 × 2322'
    const wait = { timeout: 45000 }
    await offline(page)
    await expect(page.locator('#files')).toHaveAttribute('accept', /\.nev\b/)
    const header = Buffer.alloc(524801)
    const file = await open(path, 'r')
    try { await file.read(header, 0, header.length, 0) } finally { await file.close() }
    await page.setInputFiles('#files', { name: 'truncated.nev', buffer: header, mimeType: 'application/octet-stream' })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Nikon N-RAW clip')
    await expect(page.locator('#count')).toHaveText('1 / 12')
    await page.setInputFiles('#files', path)
    await expect(page.locator('#dimensions')).toHaveText(dims, wait)
    await expect(page.locator('#frame')).toBeVisible()
    const picker = page.getByRole('combobox', { name: 'Clip frame' })
    const action = page.getByRole('button', { name: 'Create frame copy' })
    const preview = async number => {
      const canvas = page.locator('.burst-picker canvas')
      await expect(canvas).toHaveAccessibleName(`RAW preview of frame ${number}`, wait)
      await expect(page.locator('.burst-picker [role=status]')).toHaveText(`RAW preview · Frame ${number} · ${exposure}`)
      await expect(canvas).toHaveAttribute('width', '800')
      return canvas.evaluate(c => c.toDataURL().slice(-8192))
    }
    await page.click('#info')
    await expect(page.locator('dialog')).toContainText(`NIKON Z 8 · ${exposure}`)
    await expect(page.locator('dialog')).toContainText('Blood 2')
    await expect(picker.locator('option')).toHaveCount(252)
    await expect(action).toBeDisabled()
    const first = await preview(1)
    await picker.selectOption('12') // crosses the first timecode sector
    await picker.selectOption('251')
    const last = await preview(252)
    expect(last).not.toEqual(first)
    await action.click()
    await expect(page.locator('#filename')).toHaveText(copy, wait)
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#dimensions')).toHaveText(dims, wait)
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await page.click('#info')
    await expect(picker).toHaveValue('251')
    expect(await preview(252)).toEqual(last)
    await page.keyboard.press('Escape')
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const saved = await pending
    expect(saved.suggestedFilename()).toBe(copy.replace('.NEV', '-edit.jpg'))
    await page.locator('#strip').getByRole('button', { name, exact: true }).click()
    await expect(page.locator('#frame')).toBeVisible(wait)
    await expect(page.locator('#saturation')).toHaveValue('0')
    await page.click('#info')
    await expect(picker).toHaveValue('0')
    expect(await preview(1)).toEqual(first)
    await page.keyboard.press('Escape')
    await page.setInputFiles('#files', { name: saved.suggestedFilename(), mimeType: 'image/jpeg',
      buffer: await readFile(await saved.path()) })
    await expect(page.locator('#filename')).toHaveText(saved.suggestedFilename(), wait)
    await expect(page.locator('#dimensions')).toHaveText(dims)
  })
}

if (process.env.RAW_NEV_8K_PREFIX) {
  test('offline Nikon 8K N-RAW reads individual records and rejects a missing frame', async ({ page }, testInfo) => {
    // Use the first two complete records from Nikon's 8K SDR skin-tone
    // sample. Never persist a multi-gigabyte sparse file to IndexedDB.
    test.setTimeout(90000)
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => { throw new DOMException('Storage disabled', 'SecurityError') }
    })
    await offline(page)
    await expect(page.locator('#temporary')).toBeVisible()
    const path = testInfo.outputPath('Skin.NEV')
    const data = await readFile(process.env.RAW_NEV_8K_PREFIX)
    expect(data.length).toBe(524800 + 2 * 12020736)
    const out = await open(path, 'wx')
    try {
      await out.writeFile(data)
      await out.truncate(524288 + data.readUInt32BE(524288))
    } finally { await out.close() }
    try {
      await page.setInputFiles('#files', path)
      await expect(page.locator('#dimensions')).toHaveText('8256 × 4644', { timeout: 30000 })
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText('NIKON Z 8 · 105 mm · ƒ/4 · 1/125 s · ISO 72')
      const picker = page.getByRole('combobox', { name: 'Clip frame' })
      await expect(picker.locator('option')).toHaveCount(279)
      await picker.selectOption('2')
      await expect(page.locator('.burst-picker [role=status]')).toContainText('Preview unavailable for frame 3')
      await page.getByRole('button', { name: 'Create frame copy' }).click()
      await expect(page.locator('#toast')).toContainText('No copy created')
      await expect(page.locator('#filename')).toHaveText('Skin.NEV')
      await page.click('#info')
      await picker.selectOption('1')
      await expect(page.locator('.burst-picker canvas')).toHaveAccessibleName('RAW preview of frame 2', { timeout: 20000 })
      await page.getByRole('button', { name: 'Create frame copy' }).click()
      await expect(page.locator('#filename')).toHaveText('Skin (Frame 2).NEV', { timeout: 20000 })
      await expect(page.locator('#dimensions')).toHaveText('8256 × 4644')
    } finally { await rm(path, { force: true }) }
  })
}

if (extraDirectory) {
  for (const [name, model, dimensions, count, selected] of [
    ['canon-eos-1d-x-mark-iii-f2a6f064.crm', 'EOS-1D X Mark III · 1/25 s · ISO 100', '5472 × 2886', 30, 13],
    ['canon-eos-1d-x-mark-iii-92ac6422.crm', 'EOS-1D X Mark III · 1/30 s · ISO 800', '5472 × 2886', 41, 41],
    ['canon-eos-1d-x-mark-iii-7910361b.crm', 'EOS-1D X Mark III · 1/25 s · ISO 800', '5472 × 2886', 43, 43],
    ['canon-eos-1d-x-mark-iii-88c54970.crm', 'EOS-1D X Mark III · 1/400 s · ISO 25600', '5472 × 2886', 29, 29],
    ['canon-eos-r5-29e66495.crm', 'EOS R5 · 85 mm · ƒ/2 · 1/30 s · ISO 400', '8192 × 4320', 28, 28],
    ['canon-eos-r5-ec14d60a.crm', 'EOS R5 · 85 mm · ƒ/2 · 1/30 s · ISO 400', '8192 × 4320', 30, 25],
    ['canon-eos-r5-0ae33b0f.crm', 'EOS R5 · 85 mm · ƒ/2 · 1/50 s · ISO 800', '8192 × 4320', 30, 24],
    ['canon-eos-r5-c-0e1fbdce.crm', 'EOS R5 C · 70 mm · ƒ/2.8 · 1/50 s · ISO 100', '8192 × 4320', 240, 240],
    ['canon-eos-r5-mark-ii-2d982f58.crm', 'EOS R5m2 · 28 mm · ƒ/4.5 · 1/25 s · ISO 800', '4096 × 2160', 57, 57],
    ['canon-eos-r5-mark-ii-7983599b.crm', 'EOS R5m2 · 28 mm · ƒ/4.5 · 1/25 s · ISO 800', '4096 × 2160', 63, 25],
    ['canon-eos-r6-mark-iii-fe4f80c5.crm', 'EOS R6 Mark III · 24 mm · ƒ/5 · 1/100 s · ISO 100', '6960 × 3672', 340, 340],
    ['canon-eos-r6-mark-iii-3b4e820d.crm', 'EOS R6 Mark III · 24 mm · ƒ/4 · 1/100 s · ISO 100', '6960 × 3672', 163, 151],
    ['canon-eos-r6-mark-iii-891e5591.crm', 'EOS R6 Mark III · 24 mm · ƒ/6.3 · 1/30 s · ISO 100', '6960 × 4640', 171, 171],
  ]) {
    test(`offline Cinema RAW Light still selection (${name})`, async ({ page }) => {
      test.setTimeout(120000)
      await offline(page)
      await page.setInputFiles('#files', join(extraDirectory, name))
      await expect(page.locator('#dimensions')).toHaveText(dimensions, { timeout: 45000 })
      const canvas = page.locator('.burst-picker canvas')
      const picker = page.getByRole('combobox', { name: 'Clip frame' })
      const action = page.getByRole('button', { name: 'Create frame copy' })
      const preview = async number => {
        await expect(canvas).toHaveAccessibleName(`RAW preview of frame ${number}`, { timeout: 30000 })
        await expect(canvas).toBeVisible()
        await expect(canvas).toHaveAttribute('width', '800')
        return canvas.evaluate(c => c.toDataURL().slice(-8192))
      }
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText(model)
      await expect(picker.locator('option')).toHaveCount(count)
      await expect(action).toBeDisabled()
      const first = await preview(1)
      if (/^canon-eos-r5-[a-f0-9]{8}\.crm$/.test(name)) {
        // In these matching Log 1 and Log 3 captures, the bottom row of
        // the target has six neutral patches. Check the actual RAW preview.
        const patches = await canvas.evaluate(c => {
          const ctx = c.getContext('2d')
          return Array.from({ length: 6 }, (_, i) => {
            const x = Math.round((244 + 26 * i) * c.width / 640)
            const y = Math.round((272 + 1.5 * i) * c.width / 640)
            const { data } = ctx.getImageData(x - 4, y - 4, 9, 9)
            const channels = [0, 0, 0]
            for (let j = 0; j < data.length; j += 4) {
              for (let k = 0; k < 3; k++) channels[k] += data[j + k] / 81
            }
            return channels
          })
        })
        expect(Math.min(...patches[0])).toBeGreaterThan(230)
        expect(Math.max(...patches[5])).toBeLessThan(78)
        for (const [i, rgb] of patches.entries()) {
          expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(14)
          if (i) expect(rgb[1]).toBeLessThan(patches[i - 1][1] - 14)
        }
      }
      // A preview from an earlier selection must not replace a later one.
      await picker.selectOption('1')
      await picker.selectOption(String(selected - 1))
      const chosen = await preview(selected)
      expect(chosen).not.toEqual(first)
      await action.click()
      const copy = name.replace('.crm', ` (Frame ${selected}).crm`)
      await expect(page.locator('#filename')).toHaveText(copy, { timeout: 45000 })
      await expect(page.locator('#frame')).toBeVisible()
      await page.click('[data-preset=Mono]')
      await page.reload()
      await expect(page.locator('#dimensions')).toHaveText(dimensions, { timeout: 45000 })
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#info')
      await expect(page.locator('dialog dt:has-text("Clip frame") + dd')).toHaveText(`${selected} of ${count}`)
      await expect(picker).toHaveValue(String(selected - 1))
      await expect(action).toBeDisabled()
      expect(await preview(selected)).toEqual(chosen)
      await picker.selectOption('2')
      await page.keyboard.press('Escape')
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${dimensions} px`)
      await page.selectOption('#size', '1200')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      expect((await pending).suggestedFilename()).toBe(copy.replace('.crm', '-edit.jpg'))
    })
  }

  for (const [name, model, dims, count, number, iso, secondISO] of [
    ['canon-eos-r7-ad3c93b8.cr3', 'EOS R7', '6960 × 4640', 66, 66, 160, 160],
    ['canon-eos-r10-6478f75c.cr3', 'EOS R10', '3008 × 4512', 26, 26, 100, 100],
    ['canon-eos-r8-4c9a8911.cr3', 'EOS R8', '6000 × 4000', 11, 7, 2000, 1600],
  ]) {
    test(`offline ${model} RAW burst preserves selected frame and independent edits`, async ({ page }) => {
      test.setTimeout(180000)
      await offline(page)
      const copy = name.replace('.cr3', ` (Frame ${number}).cr3`)
      const select = page.getByRole('combobox', { name: 'Burst frame' })
      const button = page.getByRole('button', { name: 'Create frame copy' })
      const previous = page.getByRole('button', { name: 'Previous burst frame' })
      const next = page.getByRole('button', { name: 'Next burst frame' })
      const camera = page.locator('.burst-picker canvas')
      const status = page.locator('.burst-picker [role=status]')
      async function preview(frame, speed) {
        await expect(camera).toHaveAccessibleName(`Camera preview of frame ${frame}`)
        await expect(camera).toBeVisible()
        await expect(camera).toHaveAttribute('width', model === 'EOS R10' ? '1080' : '1620')
        await expect(camera).toHaveAttribute('height', model === 'EOS R10' ? '1620' : '1080')
        await expect(status).toContainText(`Frame ${frame} ·`)
        await expect(status).toContainText(`ISO ${speed}`)
        return camera.evaluate(c => c.toDataURL('image/jpeg', .4).slice(-4096))
      }
      async function check(filename, frame, speed) {
        await expect(page.locator('#filename')).toHaveText(filename, { timeout: 45000 })
        await expect(page.locator('#frame')).toBeVisible({ timeout: 45000 })
        await expect(page.locator('#dimensions')).toHaveText(dims)
        await page.click('#info')
        await expect(page.locator('dialog')).toContainText('Blood 2')
        await expect(page.locator('dialog')).toContainText(model)
        await expect(page.locator('dialog')).toContainText(`ISO ${speed}`)
        await expect(page.locator('dialog dt:has-text("Burst frame") + dd')).toHaveText(`${frame} of ${count}`)
        await expect(select).toHaveValue(String(frame - 1))
        await expect(select.locator('option')).toHaveCount(count)
        await expect(button).toBeDisabled()
        await preview(frame, speed)
      }
      const pixels = () => page.locator('#preview').evaluate(canvas => {
        const ctx = new OffscreenCanvas(160, 160).getContext('2d')
        ctx.drawImage(canvas, 0, 0, 160, 160)
        return [...ctx.getImageData(0, 0, 160, 160).data.filter((_, i) => i % 4 === 1)]
      })
      await page.setInputFiles('#files', join(extraDirectory, name))
      await check(name, 1, iso)
      await page.keyboard.press('Escape')
      const original = await pixels()
      await page.click('[data-preset=Mono]')
      await page.keyboard.press('4')
      await page.click('#info')
      const first = await preview(1, iso)
      await expect(previous).toBeDisabled()
      await next.click()
      await expect(select).toHaveValue('1')
      await expect(button).toBeEnabled()
      await previous.click()
      await expect(button).toBeDisabled()
      await select.selectOption(String(number - 1))
      const selected = await preview(number, secondISO)
      expect(selected).not.toEqual(first)
      if (number === count) await expect(next).toBeDisabled()
      await button.click()
      await check(copy, number, secondISO)
      expect(await preview(number, secondISO)).toEqual(selected)
      await expect(page.locator('dialog')).toContainText('4 / 5')
      await page.keyboard.press('Escape')
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#undo')
      await expect(page.locator('#saturation')).toHaveValue('0')
      await page.keyboard.press('2')
      await page.reload()
      await check(copy, number, secondISO)
      await expect(page.locator('dialog')).toContainText('2 / 5')
      await page.keyboard.press('Escape')
      const chosen = await pixels()
      expect(chosen).not.toEqual(original)
      await page.locator('#strip').getByRole('button', { name, exact: true }).click()
      await check(name, 1, iso)
      await expect(page.locator('dialog')).toContainText('4 / 5')
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#delete')
      await page.click('#remove')
      await expect(page.locator('#filename')).toHaveText(copy)
      await page.reload()
      await check(copy, number, secondISO)
      await page.keyboard.press('Escape')
      expect(await pixels()).toEqual(chosen)
      await page.click('#export')
      await page.selectOption('#size', '1200')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const download = await pending
      expect(download.suggestedFilename()).toBe(copy.replace('.cr3', '-edit.jpg'))
      expect((await readFile(await download.path())).length).toBeGreaterThan(5000)
    })
  }
}

for (const [folder, cases] of [[directory, [...cameras, ...large]], [extraDirectory, extraCameras],
  [ricohDirectory, ricohFrames], [galleryDirectory, galleryFrames],
  [digicamDirectory, digicam], [metadataDirectory, metadata], [specialDirectory, special], [k25Directory, dc25],
  [lytroDirectory, lightFields], [smalDirectory, pv2], [flextightDirectory, scans], [contaxDirectory, contaxFrames],
  [sbigDirectory, sbigFrames], [kodakDirectory, dcsFrames], [smalScenes, segmented], [smalSet, pocket],
  [axiomDirectory, axiomFrames], [leafDirectory, leafFrames], [phaseDirectory, phaseFrames]]) {
  if (!folder) continue
  for (const [name, model, w, h] of cases) {
    const details = smokeFiles.has(name) ? { tag: '@smoke' } : {}
    test(`offline Blood import of ${model ?? 'camera dump'} (${name})`, details, async ({ page }) => {
      test.setTimeout(hdrMasks[name] || cases === phaseFrames ? 150000 : 90000)
      await offline(page)
      await page.setInputFiles('#files', join(folder, name))
      await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`, { timeout: 60000 })
      await expect(page.locator('#frame')).toBeVisible()
      await info(page, 'Blood', model)
      const range = await page.locator('#preview').evaluate(canvas => {
        const ctx = new OffscreenCanvas(16, 16).getContext('2d')
        ctx.drawImage(canvas, 0, 0, 16, 16)
        const greens = ctx.getImageData(0, 0, 16, 16).data.filter((_, i) => i % 4 === 1)
        return Math.max(...greens) - Math.min(...greens)
      })
      if (cases === contaxFrames) {
        const mean = await page.locator('#preview').evaluate(c => {
          const { data } = c.getContext('2d').getImageData(c.width / 2 - 64, c.height / 2 - 64, 128, 128)
          let green = 0
          for (let i = 1; i < data.length; i += 4) green += data[i]
          return green / (128 * 128)
        })
        expect(Math.abs(mean - (name.includes('D5') ? 53 : 249))).toBeLessThan(5)
      } else if (cases === sbigFrames) {
        const mean = await page.locator('#preview').evaluate(c => {
          const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
          let total = 0
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return -1
            total += data[i]
          }
          return total / (c.width * c.height)
        })
        expect(mean).toBeCloseTo([96.52, 136.73, 150.37][cases.findIndex(([f]) => f === name)], 0)
      } else if (cases === pocket && /_dwhite|_600x800/.test(name)) {
        expect(range).toBe(0)
        expect(await page.locator('#preview').evaluate(c =>
          [...c.getContext('2d').getImageData(12, 12, 1, 1).data])).toEqual([255, 255, 255, 255])
      } else if (cases === pv2) {
        // The real PV2 captures are dark calibrations. Preserve their
        // noise near black without stretching it into a bright photograph.
        const [mean, peak] = await page.locator('#preview').evaluate(c => {
          const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
          let sum = 0, max = 0
          for (let i = 1; i < data.length; i += 4) {
            sum += data[i]
            max = Math.max(max, data[i])
          }
          return [4 * sum / data.length, max]
        })
        expect(mean).toBeGreaterThan(3)
        expect(mean).toBeLessThan(8)
        expect(peak).toBeGreaterThan(48)
        expect(peak).toBeLessThan(128)
      } else if (cases === segmented) {
        const spot = name === 'IMG_0001.RAW' ? [1075, 413] : [1011, 813]
        const [red, green, blue] = await page.locator('#preview').evaluate((canvas, [x, y]) => {
          const { data } = canvas.getContext('2d').getImageData(x - 10, y - 10, 20, 20)
          return [0, 1, 2].map(c => data.filter((_, i) => i % 4 === c).reduce((a, b) => a + b) / 400)
        }, spot)
        expect(red).toBeGreaterThan(Math.max(green, blue) + 20)
        expect(range).toBeGreaterThan(100)
      } else if (cases === axiomFrames && ['black.raw12', 'ClippedWall.raw12', 'test_pattern.raw16'].includes(name)) {
        const values = await page.locator('#preview').evaluate(c => {
          const ctx = c.getContext('2d')
          const means = [0, 0, 0]
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data
          for (let i = 0; i < pixels.length; i += 4) {
            for (let k = 0; k < 3; k++) means[k] += pixels[i + k]
          }
          return means.map(v => 4 * v / pixels.length)
        })
        if (name === 'black.raw12') expect(Math.max(...values)).toBeLessThan(8)
        if (name === 'ClippedWall.raw12') expect(Math.min(...values)).toBeGreaterThan(230)
        if (name === 'test_pattern.raw16') {
          expect(values[0]).toBeGreaterThan(125)
          expect(values[0]).toBeLessThan(200)
          expect(new Set(values).size).toBe(1)
        }
      } else if (name === 'DSC_9960.NEF') expect(range).toBeLessThan(10)
      else expect(range).toBeGreaterThan(45)
      if (cases === dcsFrames) {
        const { spread, patches } = await page.locator('#preview').evaluate(c => {
          const ctx = c.getContext('2d')
          const { data } = ctx.getImageData(0, 0, c.width, c.height)
          let spread = 0
          for (let i = 0; i < data.length; i += 4) spread = Math.max(spread, Math.abs(data[i] - data[i + 2]))
          const patches = [.56, .67, .78].map(x => [...ctx.getImageData(x*c.width, .42*c.height, 1, 1).data])
          return { spread, patches }
        })
        if (name === 'BARN605A.TIF' || name === 'DCS760M.dcr') expect(spread).toBe(0)
        else expect(spread).toBeGreaterThan(24)
        if (/^DCS(330|620x?|720x)\./.test(name)) {
          for (const [i, rgb] of patches.entries()) {
            expect(rgb[i]).toBeGreaterThan(Math.max(rgb[(i+1)%3], rgb[(i+2)%3]) + 25)
          }
        }
      }
      if (cases === scans) {
        // These positions are in the independently saved positive images,
        // after the transparency's 270-degree rotation and film inversion.
        const { top, bottom, colour } = await page.locator('#preview').evaluate(c => {
          const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
          let top = 0, bottom = 0, colour = 0
          for (let y = 0; y < c.height; y++) {
            for (let x = 0; x < c.width; x++) {
              const p = 4 * (y * c.width + x)
              if (y < c.height / 8) top += data[p + 1]
              if (y >= c.height / 2 && y < 3 * c.height / 4) bottom += data[p + 1]
              colour = Math.max(colour, Math.abs(data[p] - data[p + 2]))
            }
          }
          return { top: top * 8 / (c.width * c.height), bottom: bottom * 4 / (c.width * c.height), colour }
        })
        expect(bottom).toBeGreaterThan(top + 50)
        if (name === 'black&white.fff') expect(colour).toBe(0)
        else expect(colour).toBeGreaterThan(75)
      }
      if (cases === pv2 || cases === pocket || cases === scans || cases === contaxFrames || cases === sbigFrames) {
        await page.click('#info')
        await expect(page.locator('dialog dt:text-is("Camera") + dd')).toHaveText(model)
        await expect(page.locator('dialog')).toContainText('Blood 2')
        await page.keyboard.press('Escape')
      }
      if (hdrMasks[name]) {
        const coverage = () => page.locator('#preview').evaluate(c => {
          const ctx = c.getContext('2d')
          return [ctx.getImageData(0, 0, 1, 1).data[3], ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data[3]]
        })
        await expect.poll(coverage).toEqual([0, 255])
        await page.click('[data-preset=Mono]')
        await page.reload()
        // The history is restored before the worker has decoded the HDR tiles.
        await expect(page.locator('#frame')).toBeVisible({ timeout: 60000 })
        await expect(page.locator('#saturation')).toHaveValue('-100')
        await expect.poll(coverage).toEqual([0, 255])
        await page.click('#export')
        await page.selectOption('#format', 'PNG')
        await expect(page.locator('#output-size')).toHaveText('6000 × 4000 px')
        const pending = page.waitForEvent('download')
        await page.click('#download')
        await checkPng(page, await pending, hdrMasks[name])
        await expect(page.locator('#dimensions')).toHaveText('6000 × 4000')
        await expect.poll(coverage).toEqual([0, 255])
      }
      if (cases === lightFields) {
        const [r, g, b] = await page.locator('#preview').evaluate(canvas => {
          // Average the whole patch. Browser downsampling to a single
          // pixel can pick just the darkest part of the night exposure.
          const w = canvas.width / 8, h = canvas.height / 8
          const { data } = canvas.getContext('2d').getImageData(3 * w, 5 * h, w, h)
          const sums = [0, 0, 0]
          for (let i = 0; i < data.length; i += 4) {
            for (let c = 0; c < 3; c++) sums[c] += data[i + c]
          }
          return sums.map(value => 4 * value / data.length)
        })
        if (name.endsWith('.lfp')) expect(Math.min(r, g)).toBeGreaterThan(b + 100)
        else if (name.endsWith('.lfx')) expect(r).toBeGreaterThan(g + 15)
        else if (name === 'Cactus.lfr') expect(b).toBeGreaterThan(r + 30)
        else expect(Math.min(r, b)).toBeGreaterThan(g + 35)
      }
      if (cases === lightFields || cases === pv2 || cases === scans || cases === contaxFrames || cases === sbigFrames ||
          cases === dcsFrames || cases === segmented || cases === pocket || cases === axiomFrames || cases === leafFrames ||
          cases === phaseFrames ||
          name === '131.cr2' || name === '864.raf' || name === '7783.dng' || name.includes('quicktake-150') ||
          name.endsWith('DC0008L.KDC') || name.endsWith('QV-5000_04.cam') || name.endsWith('.K25')) {
        await page.click('[data-preset=Mono]')
        await page.reload()
        await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`, { timeout: cases === phaseFrames ? 60000 : 15000 })
        await expect(page.locator('#frame')).toBeVisible()
        await info(page, 'Blood', model)
        await expect(page.locator('#saturation')).toHaveValue('-100')
        await page.click('#export')
        const pending = page.waitForEvent('download')
        await page.click('#download')
        const download = await pending
        const bytes = await readFile(await download.path())
        await page.setInputFiles('#files', { name: download.suggestedFilename(), mimeType: 'image/jpeg', buffer: bytes })
        await expect(page.locator('#filename')).toHaveText(download.suggestedFilename())
        await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`)
      } else if (large.some(([id]) => name === id) || name.startsWith('apple-iphone-15-')) {
        await page.click('#export')
        await expect(page.locator('#output-size')).toHaveText(`${w} × ${h} px`)
        await page.selectOption('#size', '1200')
        const pending = page.waitForEvent('download')
        await page.click('#download')
        const download = await pending
        expect((await readFile(await download.path())).length).toBeGreaterThan(5000)
      }
    })
  }
}

if (directory) {
  for (const [source, member, camera, dims] of [
    ['1972.iiq', '0.IIQ', 'Credo 40', '7320 × 5484'],
    ['3196.mos', '0.mos', 'Leaf Aptus 22 · 80 mm · ƒ/9.5 · 1/128 s · ISO 25', '5344 × 4008'],
    ['2663.cr3', '0.CR3', 'EOS M50', '4000 × 4000'],
    ['4264.dng', '0.DNG', 'iPhone 12 Pro', '3024 × 4032'],
  ]) {
    test(`offline Capture One EIP retains the ${member} original and rejects corrupt packages`, async ({ page }) => {
      test.setTimeout(90000)
      await offline(page)
      await expect(page.locator('#files')).toHaveAttribute('accept', /\.eip/)
      const buffer = packEip(await readFile(join(directory, source)), member)
      const input = { name: 'Studio.EIP', mimeType: 'application/x-captureone', buffer }
      await page.setInputFiles('#files', input)
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 30000 })
      await expect(page.locator('#frame')).toBeVisible()
      await info(page, 'Blood', camera)
      const colour = () => page.locator('#preview').evaluate(canvas => {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        let difference = 0
        for (let i = 0; i < data.length; i += 4 * 47) {
          difference = Math.max(difference, Math.abs(data[i] - data[i + 2]))
        }
        return difference
      })
      await expect.poll(colour).toBeGreaterThan(20)
      await page.click('[data-preset=Mono]')
      await page.reload()
      await expect(page.locator('#frame')).toBeVisible({ timeout: 30000 })
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await info(page, 'Blood', camera)
      await expect.poll(colour).toBe(0)
      const retained = await page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('lightflow-blood')
        request.onsuccess = () => {
          const db = request.result
          const files = db.transaction('files').objectStore('files').getAll()
          files.onsuccess = () => resolve(files.result.map(file => [file.name, file.size]))
          files.onerror = () => reject(files.error)
          db.close()
        }
        request.onerror = () => reject(request.error)
      }))
      expect(retained).toEqual([[input.name, buffer.length]])
      await page.setInputFiles('#files', { ...input, name: 'short.eip', buffer: buffer.subarray(0, -1) })
      await expect(page.locator('#toast')).toContainText('Unsupported or incomplete Capture One EIP')
      buffer[1 << 22] ^= 1
      await page.setInputFiles('#files', { ...input, name: 'damaged.eip' })
      await expect(page.locator('#toast')).toContainText('Damaged Capture One EIP original', { timeout: 15000 })
      await expect(page.locator('#filename')).toHaveText(input.name)
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const download = await pending
      expect(download.suggestedFilename()).toBe('Studio-edit.jpg')
      await page.setInputFiles('#files', { name: download.suggestedFilename(),
        mimeType: 'image/jpeg', buffer: await readFile(await download.path()) })
      await expect(page.locator('#filename')).toHaveText(download.suggestedFilename())
      await expect(page.locator('#dimensions')).toHaveText(dims)
      await expect(page.locator('#frame')).toBeVisible()
      await expect.poll(colour).toBeLessThanOrEqual(2)
    })
  }

  for (const [name, sequence, dims, speeds, chosen] of [
    ['1753.dng', 'Pixel Shift', '6000 × 4000', [80, 80, 80, 80], 4],
    ['2471.pef', 'Pixel Shift', '7360 × 4912', [125, 125, 125, 125], 3],
    ['5835.pef', 'HDR', '6192 × 4128', [200, 800, 50], 2],
    ['1344.raf', 'Sensor', '2816 × 2116', [240, 240], 2],
    ['1344.eip', 'Sensor', '2816 × 2116', [240, 240], 2],
    ['2634.raf', 'Sensor', '3009 × 2014', [13, 13], 2],
    ['3425.raf', 'Sensor', '2808 × 2108', [105, 105], 2],
  ]) {
    const maker = name.endsWith('.raf') ? 'Fujifilm' : 'Pentax'
    test(`offline ${maker} ${sequence} frame selection (${name})`, async ({ page }) => {
      test.setTimeout(150000)
      await offline(page)
      const input = name.endsWith('.eip') ? { name, mimeType: 'application/x-captureone',
        buffer: packEip(await readFile(join(directory, name.replace('.eip', '.raf'))), '0.RAF') } : join(directory, name)
      await page.setInputFiles('#files', input)
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 45000 })
      await page.click('[data-preset=Mono]')
      await page.click('#info')
      const picker = page.getByRole('combobox', { name: `${sequence} frame` })
      const status = page.locator('.burst-picker [role=status]')
      const canvas = page.locator('.burst-picker canvas')
      const action = page.getByRole('button', { name: 'Create frame copy' })
      await expect(picker.locator('option')).toHaveCount(speeds.length)
      if (sequence === 'Sensor') await expect(page.locator('.burst-picker')).toContainText('two sensor readouts')
      await expect(action).toBeDisabled()
      const frames = new Set()
      for (let i = 0; i < speeds.length; i++) {
        await picker.selectOption(String(i))
        await expect(status).toContainText(`RAW preview · Frame ${i + 1} ·`, { timeout: 30000 })
        await expect(status).toContainText(`1/${speeds[i]} s`)
        await expect(canvas).toBeVisible()
        frames.add(await canvas.evaluate(c => c.toDataURL().slice(-8192)))
      }
      expect(frames.size).toBe(speeds.length)
      await picker.selectOption(String(chosen - 1))
      await action.click()
      const copy = name.replace('.', ` (Frame ${chosen}).`)
      await expect(page.locator('#filename')).toHaveText(copy, { timeout: 45000 })
      await expect(page.locator('#frame')).toBeVisible()
      await page.reload()
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 45000 })
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#info')
      await expect(page.locator('dialog dt:text-is("Camera") + dd')).toContainText(`1/${speeds[chosen - 1]} s`)
      await expect(picker).toHaveValue(String(chosen - 1))
      await expect(action).toBeDisabled()
      await page.keyboard.press('Escape')
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${dims} px`)
      await page.selectOption('#size', '1200')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const downloaded = await pending
      expect(downloaded.suggestedFilename()).toBe(copy.replace(/\.[^.]+$/, '-edit.jpg'))
      expect((await readFile(await downloaded.path())).length).toBeGreaterThan(5000)
      await page.keyboard.press('Escape')
      await page.locator('#strip').getByRole('button', { name, exact: true }).click()
      await expect(page.locator('#dimensions')).toHaveText(dims, { timeout: 45000 })
      await page.click('#info')
      await expect(picker).toHaveValue('0')
      await expect(page.locator('dialog dt:text-is("Camera") + dd')).toContainText(`1/${speeds[0]} s`)
    })
  }

  for (const [name, w, h] of [['3839.dng', 4016, 1892], ['3978.dng', 1198, 1600]]) {
    test(`offline JPEG with a misleading extension (${name})`, async ({ page }) => {
      await offline(page)
      await page.setInputFiles('#files', join(directory, name))
      await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`)
      await page.click('#info')
      await expect(page.locator('dialog dt:has-text("RAW decoder")')).toHaveCount(0)
    })
  }

  test('a raspistill JPEG opens its BRCM raster and remembers the decoder', async ({ page }) => {
    await offline(page)
    const buffer = await readFile(join(directory, '4174.raw'))
    await page.setInputFiles('#files', { name: 'raspistill.jpg', mimeType: 'image/jpeg', buffer })
    await expect(page.locator('#dimensions')).toHaveText('4056 × 3040')
    await info(page, 'Blood', 'RP_imx477')
    await page.reload()
    await expect(page.locator('#dimensions')).toHaveText('4056 × 3040')
    await info(page, 'Blood', 'RP_imx477')
  })

}
