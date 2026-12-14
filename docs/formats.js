'use strict'
// 100% public FDA SEQC2 (HCC1395/BL) & standard bioinformatics format examples.
// Zero private patient IDs, zero internal paths, zero emoji.
window.WES_FORMATS = {
  fastq: {
    name: 'FASTQ（成對原始定序檔 R1 / R2）',
    badge: '每 4 行 = 1 條讀段 · Phred+33',
    summary: '定序儀吐出的最原始文字檔（通常壓成 .fastq.gz）。每 4 行為一筆讀段，R1 與 R2 必須逐筆同順序配對。',
    raw: `@K00281:15:HM775BBXX:5:2104:23632:44623 1:N:0:ATCACG
GCTAGCTTGACCTGGAATTCGGCTAATGCTAGCGTTACGAGGGGGGGGGGGGGGG
+
AAFFFJJJJJJJJJJJJJJJJJJJJJJJJJFJJJJJ77777###############`,
    fields: [
      { tag: 'id', key: '第 1 行 @Read_ID', meaning: '儀器與座標編號，R1/R2 必須完全成對。', critical: true, why: '若 R1/R2 條數或順序跑掉，bwa-mem2 與 fastp 會直接中斷或錯配。' },
      { tag: 'seq', key: '第 2 行 鹼基序列', meaning: 'ATCGN 讀段序列，尾端常殘留建庫接頭或 NovaSeq polyG（GGGGGG）。', critical: true, why: 'NovaSeq 雙色光學「無訊號＝G」，沒開 fastp 去 polyG 會產生大量假變異。' },
      { tag: 'qual', key: '第 4 行 品質字串', meaning: 'ASCII 編碼（Phred+33），字元越高代表錯誤率越低（F/J ≈ Q37–41，# ≈ Q2）。', critical: true, why: 'Trimmomatic 需手動指定 -phred33；品質滑落區間會被修剪掉。' }
    ]
  },
  fasta: {
    name: 'GRCh38 參考基因體（.fa + .fai + .dict）',
    badge: 'GDC 2,779 contigs vs Broad 3,366 contigs',
    summary: '所有比對、突變偵測與正規化共用的座標基準；除了主檔 .fa，還必須搭配索引 .fai 與序列字典 .dict。',
    raw: `# GRCh38.d1.vd1.fa.fai（染色體名 / 長度 / 位元偏移 / 行寬）
chr1	248956422	112	70	71
chr2	242193529	252513167	70	71

# GRCh38.d1.vd1.dict（GATK 必查的序列字典）
@SQ	SN:chr1	LN:248956422	M5:2648ae1bacce4ec4b6cf337dcae37816`,
    fields: [
      { tag: 'contig', key: 'SN 染色體命名（chr1 vs 1）', meaning: '決定整條流程有沒有帶 chr 前綴與 contig 總數。', critical: true, why: 'GDC 版（2,779 條）與 Broad 版（3,366 條）混用時，GATK Mutect2/BQSR 會直接報字典不相容。' },
      { tag: 'fai', key: '.fa.fai + .dict', meaning: 'samtools faidx 產生的快速隨機讀取索引，與 Picard/GATK 的字典檔。', critical: true, why: 'DeepSomatic 與 bcftools norm 需要 .fai；GATK 系列缺 .dict 會立刻停止。' },
      { tag: 'bwaidx', key: 'BWA 索引檔不相容', meaning: 'BWA-MEM 產 .bwt/.sa；bwa-mem2 產 .0123/.bwt.2bit.64（約 10 GB）。', critical: false, why: '兩套比對工具不能共用索引，必須各自建立一次。' }
    ]
  },
  bam: {
    name: 'BAM 比對檔（.bam + .bai，SEQC2 真實標頭與讀段）',
    badge: '二進位壓縮 SAM · 座標排序必備',
    summary: '把每條定序讀段貼回 GRCh38 座標後的標準輸入檔；標頭（Header）裡的 3 行設定決定下游會不會報錯。',
    raw: `# 標頭（samtools view -H WES_LL_T_1.bam）
@HD	VN:1.5	SO:coordinate
@SQ	SN:chr1	LN:248956422
@RG	ID:WES_LL_T_1	LB:na	PL:ILLUMINA	SM:WES_LL_T_1	PU:na

# 比對讀段（QNAME / FLAG / RNAME / POS / MAPQ / CIGAR / RNEXT / PNEXT / TLEN）
K00281:15:HM775BBXX:5:2104:23632:44623	147	chr1	12001445	60	150M	=	12001288	-307
K00281:15:HM775BBXX:1:2103:14235:8576	83	chr1	12001451	60	149M	=	12001377	-223`,
    fields: [
      { tag: 'hd', key: '@HD SO:coordinate', meaning: '宣告 BAM 已依染色體座標排序（而非讀段名稱排序）。', critical: true, why: 'samtools index、markdup 與所有突變偵測工具都要求座標排序，未排序會無法建 .bai。' },
      { tag: 'sq', key: '@SQ 參考序列字典', meaning: '記錄比對時使用的染色體清單與精確長度。', critical: true, why: '必須與下游 FASTA 一致；混用 GDC 與 Broad GRCh38 會讓 GATK 報錯。' },
      { tag: 'rg', key: '@RG SM:樣本名稱', meaning: 'Read Group 標頭，標記這批讀段屬於哪個樣本與定序平台。', critical: true, why: 'GATK Mutect2 的 -normal 參數就是精準比對這個 SM 字串，打錯一字直接失敗。' },
      { tag: 'flag', key: '第 2 欄 FLAG（如 147 / 83 / 0x400）', meaning: '位元旗標：147/83 表示成對正常比對；若加上 1024（0x400）代表 PCR 重複讀段。', critical: true, why: 'Picard 與 samtools markdup 只標記 0x400 不刪除讀段，下游 caller 會自動略過它（samtools fixmate 必加 -m 寫入 ms 分數）。' },
      { tag: 'tlen', key: '第 9 欄 TLEN（如 -307 / -223）', meaning: '成對讀段推算出的 DNA 片段長度（insert size）。', critical: false, why: 'Pindel 的 config.txt 必須填平均片段長度，若隨便填 250 與實際差太多會漏掉大型 Indel。' }
    ]
  },
  bed: {
    name: '捕獲區間 BED（.bed / .bed.gz + .tbi）',
    badge: '0-based 半開區間 [start, end)',
    summary: '外顯子捕獲試劑組（如 Agilent V6/V8、Twist）的目標區間清單，用來把計算量壓縮到全基因體的 2% 左右。',
    raw: `# exome_primary.bed（3 欄：染色體 / 0-based 起點 / 1-based 終點）
chr1	12080	12251
chr1	12595	12802
chr1	13163	13658`,
    fields: [
      { tag: 'coord', key: '0-based [start, end)', meaning: '起點從 0 起算、終點不含（與 VCF 1-based 不同）。', critical: false, why: '不要手寫加減 1 轉換，直接以廠商原始 3 欄 BED 為準並統一用 chr 前綴。' },
      { tag: 'tabix', key: 'bgzip + tabix -p bed', meaning: '將 .bed 壓成 .bed.gz 並建立 .bed.gz.tbi 索引。', critical: true, why: 'Strelka2 的 --callRegions 強制吃 .bed.gz + .tbi，直接給純文字 .bed 會報錯。' },
      { tag: 'kit', key: '試劑組版本一致', meaning: '不同世代捕獲範圍差很大（如 V5 約 50 Mb、V8 約 41.6 Mb）。', critical: true, why: '套錯捕獲區 BED 會把真實外顯子突變切在區外導致漏檢。' }
    ]
  },
  deepsomatic_vcf: {
    name: 'DeepSomatic 1.11.0 原始 VCF（SEQC2 真實輸出）',
    badge: 'VCFv4.2 · 單樣本欄 · 77,681 → 696 PASS',
    summary: 'DeepSomatic 預設輸出全部候選位點（含雜訊與生殖系），且把正常樣本讀數嵌在同一欄的 NDP/NAD/NAF 中。加 --vcf_stats_report 可另產互動 HTML 統計報表。',
    funnel: [
      { label: 'RefCall（雜訊）', n: 61989, pct: 79.8, color: '#94a3b8' },
      { label: 'GERMLINE（生殖系）', n: 13950, pct: 18.0, color: '#d97706' },
      { label: 'NoCall（低覆蓋）', n: 1046, pct: 1.3, color: '#cbd5e1' },
      { label: 'PASS（體細胞）', n: 696, pct: 0.9, color: '#007c76' }
    ],
    tabs: [
      {
        label: 'PASS（體細胞 SNV）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tWES_LL_T_1
chr1\t12001578\t.\tC\tT\t28.8\tPASS\t.\tGT:GQ:DP:AD:VAF:NDP:NAD:NAF:PL\t1/1:29:33:26,7:0.212121:62:61,0:0:28,43,0`,
        verdict: '真陽性體細胞 SNV：腫瘤 7/33 條讀段支持 T（VAF 21.2%），正常組織 0/61（NAF 0%）。注意 GT 寫 1/1 是模型編碼「Somatic」，不是純合突變！'
      },
      {
        label: 'PASS（體細胞 Indel）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tWES_LL_T_1
chr1\t59893839\t.\tAAAATC\tA\t35.3\tPASS\t.\tGT:GQ:DP:AD:VAF:NDP:NAD:NAF:PL\t1/1:26:66:25,41:0.621212:93:93,0:0:35,26,0`,
        verdict: '真陽性 5 bp 缺失（AAAATC → A）：腫瘤 41/66（62.1%）、正常 0/93（0%），QUAL 35.3 通過門檻。'
      },
      {
        label: 'GERMLINE（生殖系）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tWES_LL_T_1
chr1\t972229\t.\tT\tC\t59.2\tGERMLINE\t.\tGT:GQ:DP:AD:VAF:NDP:NAD:NAF:PL\t0/0:49:54:0,54:1:107:58,49:0.457944:59,0,49`,
        verdict: '生殖系多型性：正常組織也有 49/107 條讀段帶 C（NAF 45.8%），模型標為 GERMLINE 濾除，不可當體細胞突變。'
      },
      {
        label: 'RefCall（濾除雜訊）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tWES_LL_T_1
chr1\t187497\t.\tG\tA\t0\tRefCall\t.\tGT:GQ:DP:AD:VAF:NDP:NAD:NAF:PL\t0/0:36:101:61,40:0.39604:139:90,49:0.352518:0,36,49`,
        verdict: '背景雜訊／參考位點：腫瘤（39.6%）與正常（35.3%）幾乎相同且 QUAL=0，占原始檔案近 80%，下游必先濾 FILTER=PASS。'
      }
    ],
    fields: [
      { tag: 'filter', key: 'FILTER（必濾 PASS）', meaning: '77,681 列中只有 696 列是 PASS（另有 RESCUED 標記大型串聯重複）。', critical: true, why: '沒濾 FILTER==PASS 就直接做統計，會把 6.2 萬筆 RefCall 與 1.4 萬筆 GERMLINE 全算成體細胞突變。' },
      { tag: 'singlecol', key: '單樣本欄 + NDP/NAD/NAF', meaning: '只輸出 1 欄腫瘤樣本，把正常樣本深度/等位數塞在 NDP、NAD、NAF，且頻率叫 VAF（非 AF）。', critical: true, why: '傳統合併腳本假設固定有 NORMAL/TUMOR 兩欄與 AF 鍵，直接讀 DeepSomatic VCF 會抓錯欄。' },
      { tag: 'gt11', key: 'GT = 1/1 不代表純合', meaning: 'DeepSomatic 三分類（0=Ref, 1=Germline, 2=Somatic）將體細胞位點編碼為 1/1。', critical: true, why: '判斷克隆性或雜合度請看 VAF（如 0.212），不要誤以為 GT=1/1 就是 100% 純合突變。' }
    ]
  },
  mutect2_vcf: {
    name: 'GATK 4.6 Mutect2 VCF（含方向過濾，SEQC2 真實輸出）',
    badge: 'VCFv4.2 · 雙樣本欄 · 含 F1R2/F2R1',
    summary: '雙樣本欄輸出（樣本順序依名稱排序），在 FORMAT 紀錄股方向計數 F1R2/F2R1，搭配 LearnReadOrientationModel 可濾掉 58% 假陽性。',
    tabs: [
      {
        label: 'PASS（通過方向過濾）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tWES_LL_N_1\tWES_LL_T_1
chr1\t12001578\t.\tC\tT\t.\tPASS\tDP=100;GERMQ=93;NLOD=12.95;ROQ=18;TLOD=14.02\tGT:AD:AF:DP:F1R2:F2R1:FAD:SB\t0/0:61,0:0.021:61:16,0:26,0:43,0:33,28,0,0\t0/1:26,7:0.217:33:13,1:4,3:17,4:14,12,4,3`,
        verdict: '真陽性體細胞 SNV：腫瘤 AD=26,7（AF 0.217），F1R2（13,1）與 F2R1（4,3）兩股方向都有支持，ROQ=18 通過氧化損傷過濾。'
      },
      {
        label: 'orientation（方向偏差攔截）',
        raw: `chr1\t1257061\t.\tC\tT\t.\torientation;weak_evidence\tDP=33;ROQ=1;TLOD=3.07\tGT:AD:AF:DP:F1R2:F2R1:FAD:SB\t0/0:19,0:0.070:19:6,0:6,0:12,0:10,9,0,0\t0/1:11,2:0.200:13:0,0:7,1:7,1:7,4,1,1`,
        verdict: '成功攔截的氧化／脫胺假訊號：F1R2=0,0、F2R1=7,1，變異讀段只偏在一側方向（ROQ=1），舊流程沒開 --ob-priors 就會漏放這類誤報。'
      }
    ],
    fields: [
      { tag: 'f1r2', key: 'F1R2 / F2R1 與 ROQ', meaning: '成對讀段兩側方向的等位基因計數與方向品質分數（ROQ）。', critical: true, why: '這是 LearnReadOrientationModel 辨識 OxoG（G>T）與 FFPE 脫胺（C>T）假陽性的關鍵證據。' },
      { tag: 'stats', key: '伴隨檔 .vcf.gz.stats', meaning: 'Mutect2 同時產生的統計檔，FilterMutectCalls 必須同目錄讀取。', critical: true, why: '搬移 unfiltered.vcf.gz 若漏掉 .stats，下一步過濾會直接報錯。' },
      { tag: 'sampleorder', key: '雙樣本欄順序', meaning: '依 @RG SM 名字排序，不一定是固定 NORMAL 在前。', critical: true, why: '合併程式必須依樣本名比對欄位，不可硬寫死第 10 欄就是腫瘤。' }
    ]
  },
  strelka2_vcf: {
    name: 'Strelka2 2.9.10 原始 VCF（SNV 與 Indel 分檔，SEQC2 真實輸出）',
    badge: 'VCFv4.1 · 無 AF/AD 欄 · 雙檔分開',
    summary: 'Strelka2 會分別輸出 somatic.snvs.vcf.gz 與 somatic.indels.vcf.gz，而且完全不提供 GT、AD 或 AF 欄位，必須從鹼基或 Indel tier 計數自行換算。',
    tabs: [
      {
        label: 'SNV 檔（AU/CU/GU/TU）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNORMAL\tTUMOR
chr1\t12001578\t.\tC\tT\t.\tPASS\tSOMATIC;QSS=91;SGT=CC->CT;SomaticEVS=19.98\tDP:FDP:SDP:SUBDP:AU:CU:GU:TU\t61:0:0:0:0,0:61,61:0,0:0,0\t33:0:0:0:0,0:26,26:0,0:7,7`,
        verdict: 'C → T 體細胞突變：從 TUMOR 的 CU=26,26（Tier1=26 條 C）與 TU=7,7（Tier1=7 條 T）換算 VAF = 7 / (26 + 7) = 21.2%。'
      },
      {
        label: 'Indel 檔（TAR/TIR）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNORMAL\tTUMOR
chr1\t59893839\t.\tAAAATC\tA\t.\tPASS\tSOMATIC;QSI=235;SGT=ref->het;SomaticEVS=17.22\tDP:DP2:TAR:TIR:TOR:DP50:FDP50:SUBDP50:BCN50\t93:93:90,95:0,0:8,4:96.29:0.81:0.00:0.00\t66:66:21,24:38,41:6,1:59.88:1.34:0.00:0.02`,
        verdict: '5 bp 缺失 Indel：從 TUMOR 的 TAR=21,24（參考 21）與 TIR=38,41（Indel 38）換算 VAF = 38 / (21 + 38) = 64.4%。'
      }
    ],
    fields: [
      { tag: 'noaf', key: '缺少 GT / AD / AF 欄', meaning: 'SNV 靠 REF/ALT 對應的 AU/CU/GU/TU（取 Tier1 第一數值）；Indel 靠 TAR（參考）與 TIR（Indel）。', critical: true, why: '只會讀 AD/AF 的舊合併腳本根本讀不到 Strelka2 的變異頻率；pymaftools 0.6.0 已內建自動換算。' },
      { tag: 'splitfiles', key: 'SNV / Indel 分兩支檔', meaning: '須先用 bcftools concat -a 合併再做 bcftools norm。', critical: true, why: '漏了 -a（--allow-overlaps）在 SNV 與 Indel 座標重疊時會報錯。' }
    ]
  },
  muse_vcf: {
    name: 'MuSE 2.1.2 原始 VCF（僅 SNV，SEQC2 真實輸出）',
    badge: 'VCFv4.1 · TUMOR 在前 · PASS + Tier1–5',
    summary: '舊版三工具之一，只偵測單點突變（SNV，不報 Indel）；標頭順序是 TUMOR 在前、NORMAL 在後，與 VarScan2／Strelka2 完全相反。',
    tabs: [
      {
        label: 'PASS（高精準度 98.2%）',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tTUMOR\tNORMAL
chr1\t12001578\t.\tC\tT\t.\tPASS\tSOMATIC\tGT:DP:AD:BQ:SS\t0/1:33:26,7:41,41:2\t0/0:61:61,0:40,0:.`,
        verdict: '注意第 10 欄是 TUMOR（AD=26,7）、第 11 欄才是 NORMAL（AD=61,0）；SS=2 代表 Somatic。'
      },
      {
        label: 'Tier1–5（分級門檻）',
        raw: `chr1\t841979\t.\tC\tA\t.\tTier5\tSOMATIC\tGT:DP:AD:BQ:SS\t0/1:14:12,2:40,41:2\t0/0:19:19,0:41,0:.`,
        verdict: 'Tier 數字越大可信度越低；放寬納入 Tier1–4 可多抓真實突變，但 SEQC2 實測單跑誤報會從 10 筆暴增到 144 筆。'
      }
    ],
    fields: [
      { tag: 'order', key: 'TUMOR 在前、NORMAL 在後', meaning: '不論指令引數（MuSE call T.bam N.bam）還是輸出 VCF 欄位，都是腫瘤排第一。', critical: true, why: '若跟 VarScan2（Normal 在前）搞混放反，會把腫瘤變異當成正常背景濾光。' },
      { tag: 'snvonly', key: '僅支援 SNV（無 Indel）', meaning: 'MuSE 完全不輸出插入或缺失突變。', critical: true, why: '在舊版三工具「≥2 票」規則下，等於強迫 Indel 必須同時被 Mutect2 與 VarScan2 抓到，壓低 Indel 召回率。' }
    ]
  },
  varscan2_vcf: {
    name: 'VarScan 2.4.6 原始 VCF（Somatic.hc，SEQC2 真實輸出）',
    badge: 'VCFv4.1 · 固定 NORMAL/TUMOR · FREQ 百分比字串',
    summary: '接收 samtools mpileup 串流並以 Fisher 檢定篩出 Somatic.hc；欄名永遠寫死 NORMAL 與 TUMOR，VAF 以帶 % 號的 FREQ 字串表示。',
    raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNORMAL\tTUMOR
chr1\t12001578\t.\tC\tT\t.\tPASS\tDP=64;SOMATIC;SS=2;SSC=20;GPV=1E0;SPV=9.4196E-3\tGT:GQ:DP:RD:AD:FREQ:DP4\t0/0:.:43:43:0:0%:28,15,0,0\t0/1:.:21:17:4:19.05%:7,10,3,1
chr1\t59893839\t.\tAAAATC\tA\t.\tPASS\tDP=100;SOMATIC;SS=2;SSC=104;GPV=1E0;SPV=3.3369E-11\tGT:GQ:DP:RD:AD:FREQ:DP4\t0/0:.:59:59:0:0%:20,39,0,0\t0/1:.:41:19:22:53.66%:10,9,12,10`,
    fields: [
      { tag: 'freq', key: 'FREQ 帶 % 符號（19.05%）', meaning: '不是 0–1 小數，而是字串百分比；且 RD（參考讀數）與 AD（變異讀數）拆成兩個單獨欄位。', critical: true, why: '直接 float(FREQ) 會炸掉，必須去掉 % 再除以 100；注意這裡 AD 只有 1 個數字（非 ref,alt）。' },
      { tag: 'contig', key: '缺少 ##contig 標頭且欄名固定', meaning: '不管輸入樣本叫什麼，欄名一律寫 NORMAL 與 TUMOR，且表頭沒有 ##contig。', critical: true, why: '送進 bcftools sort / norm 前常需補齊 ##contig，跨樣本合併時若沒重新命名樣本欄會撞名。' },
      { tag: 'order', key: 'mpileup 順序：NORMAL 在前', meaning: 'samtools mpileup NORMAL.bam TUMOR.bam（與 MuSE 相反）。', critical: true, why: '放反會把腫瘤與正常角色對調。' }
    ]
  },
  pindel_io: {
    name: 'Pindel（舊版中大型 Indel 專責：config.txt ＋ VCF 輸出）',
    badge: '舊版第 4 支工具 · Split-Read 斷點重組',
    summary: '舊版流程用來補抓中大型缺失／插入（10 bp 以上）的工具；輸入需先寫 config.txt 指定片段長度，輸出轉成 VCF 後交給 somatic_indelfilter.pl 與合併腳本。',
    raw: `# 輸入：config.txt（BAM 路徑 / 平均片段長度 insert_size / 樣本標籤）
/work/NORMAL.bam	285	NORMAL
/work/TUMOR.bam	290	TUMOR

# 輸出：pindel2vcf + somatic_indelfilter.pl 後之標準體細胞 Indel VCF 格式（匿名示範）
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNORMAL\tTUMOR
chr7\t55174772\t.\tGGAATTAAGAGAAGC\tG\t.\tPASS\tEND=55174786;HOMLEN=2;SVLEN=-14;SVTYPE=DEL\tGT:AD\t0/0:82,0\t0/1:45,28`,
    fields: [
      { tag: 'cfg', key: 'config.txt 平均片段長度', meaning: '每列 3 欄：BAM 路徑、該樣本實際平均片段長度、樣本名。', critical: true, why: '不要全部樣本都寫死 250；應先用 samtools stats / Picard 查實際 insert size，否則斷點搜尋視窗會偏移。' },
      { tag: 'svtype', key: 'SVTYPE / SVLEN / END / HOMLEN', meaning: '標示結構變異型態（DEL/INS/TD/INV）、長度（負數表缺失）與微同源序列長度。', critical: true, why: '微同源區（HOMLEN > 0）容易讓不同工具把同一 Indel 標在不同座標，合併前必跑 bcftools norm 左對齊。' },
      { tag: 'ad', key: 'FORMAT 僅 GT:AD（無 DP/AF）', meaning: 'Pindel 轉出的 VCF 通常只有 GT 與 AD（ref,alt），沒有 DP 與 AF 鍵。', critical: true, why: '下游過濾須從 AD 兩數相加推算 DP、計算 AF = alt/(ref+alt)；pymaftools 0.6.0 已支援自動推算。' }
    ]
  },
  norm_merge_vcf: {
    name: '正規化與合併 VCF（舊版 merge_filter_vcf.py vs pymaftools 0.6.0）',
    badge: '左對齊 ＋ 跨工具共識（SEQC2 真實輸出）',
    summary: '在合併多支工具前，必先用 bcftools norm 把 Indel 往左側精簡對齊並拆分多等位基因；合併後應產出含完整標頭的標準 VCFv4.2。',
    tabs: [
      {
        label: '新版 pymaftools 0.6.0（標準 VCFv4.2）',
        raw: `##fileformat=VCFv4.2
##contig=<ID=chr1,length=248956422>
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNORMAL\tTUMOR
chr1\t12001578\t.\tC\tT\t.\tPASS\tCALLERS=deepsomatic,mutect2,strelka2;N_CALLERS=3\tGT:DP:AD:AF\t0/0:61:61,0:0.0210\t0/1:33:26,7:0.2170`,
        verdict: '標準 VCFv4.2：含 ##fileformat、##contig、FILTER=PASS、INFO 記錄 CALLERS 與票數 N_CALLERS，統一 FORMAT=GT:DP:AD:AF，可直接進 vcf2maf。'
      },
      {
        label: '舊版 merge_filter_vcf.py 原始輸出',
        raw: `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tINFO\tFORMAT\tNORMAL\tTUMOR\tcallers\tsample
chr1\t12001578\t.\tC\tT\t.\tDP=100;TLOD=14.02\tGT:AD:AF:DP\t0/0:61,0:0.021:61\t0/1:26,7:0.217:33\tmutect2,muse,varscan2\tSAMPLE`,
        verdict: '缺少 ##fileformat 與 FILTER 欄，且多了 callers / sample 兩支非標準尾欄，所以舊流程必須再額外跑 split 與 fix 輔助腳本才能送 vcf2maf。'
      },
      {
        label: 'bcftools norm 左對齊示範',
        raw: `# 正規化前（重複鹼基區，兩支工具寫法不同 → 直接合併會漏掉交集！）
chr1\t59893841\t.\tAATCAA\tAA     # 右側多餘鹼基
chr1\t59893839\t.\tAAAATC\tA      # 最左側精簡寫法

# bcftools norm -f GRCh38.fa -m -any 後（座標與鹼基完全統一）
chr1\t59893839\t.\tAAAATC\tA`,
        verdict: 'bcftools norm 對照參考序列把同一顆 Indel 統一向左精簡，並將多等位 ALT=A,T 拆成兩列獨立記錄。'
      }
    ],
    fields: [
      { tag: 'norm', key: '左對齊與多等位拆分（-m -any）', meaning: '消除不同 caller 對同一 Indel 差 1–5 bp 的座標寫法差異。', critical: true, why: '未正規化直接比座標，同一顆真實 Indel 會被當成「各只有 1 票」而雙雙被濾掉。' },
      { tag: 'header', key: '##fileformat + FILTER 欄', meaning: '下游 vcf2maf / bcftools 嚴格檢查標準 8+ 欄結構。', critical: true, why: 'pymaftools 0.6.0 直接產合規 VCFv4.2，免掉舊流程額外的 split/fix 補頭腳本。' },
      { tag: 'dp', key: '中深度 WES 建議 min_dp=15–20', meaning: '舊版固定 DP ≥ 30 在 50–60× WES 過嚴，會切掉大量真實突變。', critical: true, why: 'SEQC2 實測顯示放寬深度並補上正規化與方向過濾後，多找回 199 筆真實突變且精準度仍達 98.5%。' }
    ]
  },
  maf: {
    name: 'MAF 註解表（vcf2maf + Ensembl VEP 輸出）',
    badge: 'Tab 分隔表格 · 直接進 pymaftools / maftools',
    summary: '把基因體座標（VCF）翻譯成生物學家與臨床醫師看得懂的基因名、胺基酸改變與突變類型表格。',
    raw: `Hugo_Symbol\tChromosome\tStart_Position\tVariant_Classification\tVariant_Type\tReference_Allele\tTumor_Seq_Allele2\tHGVSp_Short\tTumor_Sample_Barcode\tt_depth\tt_alt_count\tn_depth\tn_alt_count
TP53\tchr17\t7675088\tMissense_Mutation\tSNP\tC\tT\tp.R175H\tSAMPLE_T\t118\t64\t95\t0
EGFR\tchr7\t55174773\tIn_Frame_Del\tDEL\tGAATTAAGAGAAGCA\t-\tp.E746_A750del\tSAMPLE_T\t73\t28\t82\t0`,
    fields: [
      { tag: 'gene', key: 'Hugo_Symbol / HGVSp_Short', meaning: '標準基因名（如 TP53、EGFR）與蛋白質胺基酸縮寫（如 p.R175H）。', critical: true, why: '依賴 VEP Cache 版本與代表轉錄本（MANE Select）；舊流程 Cache 103（2021）與新版可能選出不同轉錄本。' },
      { tag: 'vclass', key: 'Variant_Classification', meaning: '功能影響分類（Missense_Mutation、Nonsense_Mutation、Frame_Shift_Del 等）。', critical: false, why: '畫 OncoPlot / LollipopPlot 時預設只顯示非同義（non-synonymous）突變。' },
      { tag: 'counts', key: 't_depth / t_alt_count / n_alt_count', meaning: '腫瘤與正常讀段計數（可即時反推 VAF = t_alt_count / t_depth）。', critical: true, why: '若 vcf2maf 的 --tumor-id / --normal-id 與 VCF 標頭不符，這些欄位會變成空白或 0。' }
    ]
  }
}

// Per-tool interactive mini I/O flow strips (all 17 tools in tools.html!)
window.WES_TOOL_FLOWS = {
  trimmomatic: {
    inputs: [{ fmt: 'fastq', label: '原始 R1/R2 FASTQ', hi: ['id', 'seq', 'qual'] }],
    action: '依接頭清單與滑動視窗修剪低品質尾端',
    outputs: [{ fmt: 'fastq', label: '修剪後 FASTQ', hi: ['qual'] }]
  },
  fastp: {
    inputs: [{ fmt: 'fastq', label: '原始 R1/R2 FASTQ', hi: ['seq', 'qual'] }],
    action: '自動偵測接頭 ＋ 去 polyG ＋ 產 HTML/JSON 品管報表',
    outputs: [{ fmt: 'fastq', label: '乾淨 FASTQ ＋ QC 報表', hi: ['seq', 'qual'] }]
  },
  bwa: {
    inputs: [
      { fmt: 'fastq', label: '修剪後 FASTQ', hi: ['id'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ BWA 索引', hi: ['contig', 'bwaidx'] }
    ],
    action: 'BWA-MEM 比對並透過 -R 寫入 @RG 樣本標籤',
    outputs: [{ fmt: 'bam', label: '含 @RG 的 SAM/BAM', hi: ['rg', 'sq'] }]
  },
  'bwa-mem2': {
    inputs: [
      { fmt: 'fastq', label: '修剪後 FASTQ', hi: ['id'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ mem2 索引', hi: ['contig', 'bwaidx'] }
    ],
    action: 'CPU 向量指令加速比對（2–3× 快）並寫入 @RG SM:',
    outputs: [{ fmt: 'bam', label: '含 @RG 的 SAM/BAM', hi: ['rg', 'sq'] }]
  },
  picard: {
    inputs: [{ fmt: 'bam', label: '未排序 SAM/BAM', hi: ['rg'] }],
    action: 'SortSam 座標排序 → MarkDuplicates 標記 0x400',
    outputs: [{ fmt: 'bam', label: '排序＋標重複 BAM/.bai', hi: ['hd', 'flag'] }]
  },
  'samtools-bqsr': {
    inputs: [{ fmt: 'bam', label: '原始比對 SAM/BAM', hi: ['rg'] }],
    action: 'sort -n → fixmate -m → sort → markdup → index',
    outputs: [{ fmt: 'bam', label: '排序＋標重複 BAM/.bai', hi: ['hd', 'flag'] }]
  },
  bqsr: {
    inputs: [
      { fmt: 'bam', label: '標記重複 BAM', hi: ['sq', 'rg'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ .fai/.dict', hi: ['contig', 'fai'] }
    ],
    action: 'BaseRecalibrator 估算品質偏差 → ApplyBQSR（新版選配）',
    outputs: [{ fmt: 'bam', label: '品質校正後 BAM', hi: ['sq', 'hd'] }]
  },
  deepsomatic: {
    inputs: [
      { fmt: 'bam', label: '配對 Normal/Tumor BAM', hi: ['hd', 'flag'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ .fai', hi: ['fai'] },
      { fmt: 'bed', label: '3 欄外顯子 BED', hi: ['kit'] }
    ],
    action: '讀段轉影像張量 → CNN 推論（選配 --vcf_stats_report 出 HTML）',
    outputs: [{ fmt: 'deepsomatic_vcf', label: 'DeepSomatic VCF（看格式！）', hi: ['filter', 'singlecol', 'gt11'] }]
  },
  mutect2: {
    inputs: [
      { fmt: 'bam', label: '配對 BAM（必核 @RG SM）', hi: ['rg', 'sq'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ .dict', hi: ['contig', 'fai'] },
      { fmt: 'bed', label: '捕獲區 BED', hi: ['kit'] }
    ],
    action: '局部單倍型重組 → LearnReadOrientationModel → FilterMutectCalls',
    outputs: [{ fmt: 'mutect2_vcf', label: 'Mutect2 過濾後 VCF', hi: ['f1r2', 'stats', 'sampleorder'] }]
  },
  strelka2: {
    inputs: [
      { fmt: 'bam', label: '配對 Normal/Tumor BAM', hi: ['hd'] },
      { fmt: 'bed', label: '.bed.gz ＋ .tbi（必壓縮）', hi: ['tabix'] }
    ],
    action: '貝氏機率模型（--exome），SNV 與 Indel 分檔輸出',
    outputs: [{ fmt: 'strelka2_vcf', label: 'Strelka2 SNV/Indel VCF', hi: ['noaf', 'splitfiles'] }]
  },
  muse: {
    inputs: [
      { fmt: 'bam', label: 'TUMOR 在前 / NORMAL 在後', hi: ['hd'] },
      { fmt: 'bed', label: '-l 目標 BED', hi: ['kit'] }
    ],
    action: 'MuSE call 馬可夫替換模型 → MuSE sump -E（僅 SNV）',
    outputs: [{ fmt: 'muse_vcf', label: 'MuSE PASS / Tier1–5 VCF', hi: ['order', 'snvonly'] }]
  },
  varscan2: {
    inputs: [
      { fmt: 'bam', label: 'NORMAL 在前 / TUMOR 在後', hi: ['hd'] },
      { fmt: 'bed', label: 'mpileup -l BED', hi: ['kit'] }
    ],
    action: 'samtools mpileup 串流 → Fisher 檢定 → processSomatic',
    outputs: [{ fmt: 'varscan2_vcf', label: 'VarScan Somatic.hc VCF', hi: ['freq', 'contig', 'order'] }]
  },
  pindel: {
    inputs: [
      { fmt: 'bam', label: '配對 BAM（必查 TLEN 片段長）', hi: ['tlen', 'hd'] },
      { fmt: 'pindel_io', label: 'config.txt（舊版設定）', hi: ['cfg'] }
    ],
    action: 'Split-read 斷點重組（舊版專責中大型 Indel）',
    outputs: [{ fmt: 'pindel_io', label: 'Pindel SV/Indel VCF', hi: ['svtype', 'ad'] }]
  },
  bcftools: {
    inputs: [{ fmt: 'strelka2_vcf', label: '各家原始 VCF', hi: ['splitfiles'] }],
    action: 'bcftools concat -a → norm -f -m -any 左對齊與拆分',
    outputs: [{ fmt: 'norm_merge_vcf', label: '正規化 VCF（看前後對照）', hi: ['norm'] }]
  },
  merge: {
    inputs: [
      { fmt: 'mutect2_vcf', label: 'Mutect2 / MuSE VCF', hi: ['sampleorder'] },
      { fmt: 'pindel_io', label: 'VarScan2 / Pindel VCF', hi: ['ad'] }
    ],
    action: '舊版逐樣本 DP≥30、AD≥3、AF≥0.05 後取 ≥2 工具共識',
    outputs: [{ fmt: 'norm_merge_vcf', label: '舊版合併輸出（缺標頭）', hi: ['header', 'dp'] }]
  },
  pymaftools: {
    inputs: [
      { fmt: 'deepsomatic_vcf', label: 'DeepSomatic 單欄 VCF', hi: ['singlecol'] },
      { fmt: 'strelka2_vcf', label: 'Mutect2 / Strelka2 等 8 家', hi: ['noaf'] }
    ],
    action: '自動辨識 8 家鍵名 → 分開 SNV/Indel 門檻 ＋ Jaccard 診斷',
    outputs: [{ fmt: 'norm_merge_vcf', label: '標準 VCFv4.2 共識檔', hi: ['header', 'dp'] }]
  },
  vep: {
    inputs: [
      { fmt: 'norm_merge_vcf', label: '標準 VCFv4.2', hi: ['header'] },
      { fmt: 'fasta', label: 'GRCh38 ＋ VEP Cache', hi: ['contig'] }
    ],
    action: 'Ensembl VEP 註解基因與胺基酸改變 → 轉 MAF 表',
    outputs: [{ fmt: 'maf', label: 'MAF 註解表（進分析繪圖）', hi: ['gene', 'vclass', 'counts'] }]
  }
}

// Same real public SEQC2 (HCC1395/BL) variants across all 5 callers!
window.WES_SAME_LOCUS = [
  {
    id: 'snv',
    tab: '同一顆真實 SNV：chr1:12001578 C → T',
    note: 'FDA SEQC2 HCC1395/BL 公開基準（5 支工具都偵測到的真陽性 SNV）。注意各家欄名順序、VAF 寫法與 GT 編碼完全不同：',
    rows: [
      { caller: 'DeepSomatic', cols: '僅 1 欄（WES_LL_T_1）', format: 'GT:GQ:DP:AD:VAF:NDP:NAD:NAF', tumor: '1/1 · DP 33 · AD 26,7 · VAF 0.212', normal: '嵌同欄：NDP 62 · NAD 61,0 · NAF 0', gotcha: 'GT=1/1 表 Somatic 非純合；必濾 FILTER=PASS' },
      { caller: 'Mutect2 4.6 OB', cols: '2 欄（Normal, Tumor）', format: 'GT:AD:AF:DP:F1R2:F2R1:SB', tumor: '0/1 · DP 33 · AD 26,7 · AF 0.217', normal: '0/0 · DP 61 · AD 61,0', gotcha: '附 F1R2(13,1) / F2R1(4,3) 股方向證據' },
      { caller: 'Strelka2', cols: '2 欄（NORMAL, TUMOR）', format: 'DP:...:AU:CU:GU:TU', tumor: 'DP 33 · CU=26 · TU=7（算得 21.2%）', normal: 'DP 61 · CU=61 · TU=0', gotcha: '完全無 GT/AD/AF，須從 CU/TU 自行換算' },
      { caller: 'MuSE 2.1.2', cols: '2 欄（TUMOR 在前！）', format: 'GT:DP:AD:BQ:SS', tumor: '0/1 · DP 33 · AD 26,7（SS=2）', normal: '0/0 · DP 61 · AD 61,0', gotcha: '樣本欄順序反過來；僅支援 SNV' },
      { caller: 'VarScan 2.4.6', cols: '2 欄（NORMAL, TUMOR）', format: 'GT:GQ:DP:RD:AD:FREQ:DP4', tumor: '0/1 · DP 21 · RD 17 · AD 4 · FREQ 19.05%', normal: '0/0 · DP 43 · RD 43 · AD 0 · 0%', gotcha: 'FREQ 帶 % 字串；mpileup 濾質後 DP 較低' }
    ]
  },
  {
    id: 'indel',
    tab: '同一顆真實 Indel：chr1:59893839 AAAATC → A（5 bp 缺失）',
    note: 'FDA SEQC2 HCC1395/BL 真陽性 5 bp 缺失（MuSE 不支援 Indel，其餘 4 支皆檢出；舊版流程另由 Pindel 補強更長的中大型 Indel）：',
    rows: [
      { caller: 'DeepSomatic', cols: '僅 1 欄（WES_LL_T_1）', format: 'GT:GQ:DP:AD:VAF:NDP:NAD:NAF', tumor: '1/1 · DP 66 · AD 25,41 · VAF 0.621', normal: '嵌同欄：NDP 93 · NAD 93,0 · NAF 0', gotcha: 'Indel F1 達 0.750，與 Mutect2 交集 0 誤報' },
      { caller: 'Mutect2 4.6 OB', cols: '2 欄（Normal, Tumor）', format: 'GT:AD:AF:DP:F1R2:F2R1:SB', tumor: '0/1 · DP 62 · AD 23,39 · AF 0.611', normal: '0/0 · DP 94 · AD 94,0', gotcha: '局部單倍型重組後估算 AD=23,39' },
      { caller: 'Strelka2', cols: '2 欄（indels.vcf.gz）', format: 'DP:DP2:TAR:TIR:TOR:...', tumor: 'DP 66 · TAR 21 · TIR 38（算得 64.4%）', normal: 'DP 93 · TAR 90 · TIR 0', gotcha: 'Indel 獨立成檔且改用 TAR/TIR 計數' },
      { caller: 'MuSE 2.1.2', cols: '—（不支援）', format: '僅偵測 SNV', tumor: '未輸出 Indel', normal: '—', gotcha: '舊版投票時會拉低 Indel 票數' },
      { caller: 'VarScan 2.4.6', cols: '2 欄（indel.Somatic.hc）', format: 'GT:GQ:DP:RD:AD:FREQ:DP4', tumor: '0/1 · DP 41 · RD 19 · AD 22 · FREQ 53.66%', normal: '0/0 · DP 59 · RD 59 · AD 0 · 0%', gotcha: 'SEQC2 實測 Indel 精準度較弱（17 真 / 31 誤）' }
    ]
  }
]
