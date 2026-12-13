include { PREPARE_REF_FAI; PREPARE_BED }                       from '../modules/samtools/main'
include { PREPARE_REF_DICT; MUTECT2_CALL; MUTECT2_LEARN_OB; MUTECT2_FILTER } from '../modules/mutect2/main'
include { STRELKA2_SOMATIC }                                   from '../modules/strelka2/main'
include { DEEPSOMATIC_CALL }                                   from '../modules/deepsomatic/main'
include { VCF_NORMALIZE as MUTECT2_NORM }                      from '../modules/vcf_normalize/main'
include { VCF_NORMALIZE as STRELKA2_NORM }                     from '../modules/vcf_normalize/main'
include { VCF_NORMALIZE as DEEPSOMATIC_NORM }                  from '../modules/vcf_normalize/main'
include { ENSEMBLE_MERGE }                                     from '../modules/ensemble/main'
include { BENCHMARK_CALLERS }                                  from '../modules/benchmark/main'

workflow BAM_TO_VCF {
    take:
    paired_ch   // tuple(meta, tumor_bam, tumor_bai, normal_bam, normal_bai)

    main:
    def active_callers = params.callers
        .toString()
        .split(',')
        .collect { it.trim().toLowerCase() }
        .findAll { it }

    def ref_fasta = file(params.ref_fasta, checkIfExists: true)

    PREPARE_REF_FAI(Channel.value(ref_fasta))
    PREPARE_REF_DICT(Channel.value(ref_fasta))

    def ref_bundle_ch = PREPARE_REF_FAI.out.fai
        .combine(PREPARE_REF_DICT.out.dict)
        .map { fasta, fai, dict -> tuple(fasta, fai, dict) }

    def bed_input = params.target_bed
        ? Channel.value(file(params.target_bed, checkIfExists: true))
        : PREPARE_REF_FAI.out.fai.map { fasta, fai -> fai }

    PREPARE_BED(bed_input, params.target_bed ? true : false)

    def normalized_vcfs = Channel.empty()

    // 1. Mutect2 (GATK 4.6 + LearnReadOrientationModel)
    if (active_callers.contains('mutect2')) {
        def germline_arg = params.germline_resource ? file(params.germline_resource, checkIfExists: true) : file("${projectDir}/NO_GERMLINE")
        def germline_tbi = params.germline_resource ? file("${params.germline_resource}.tbi", checkIfExists: true) : file("${projectDir}/NO_GERMLINE_TBI")
        def pon_arg      = params.panel_of_normals  ? file(params.panel_of_normals, checkIfExists: true)  : file("${projectDir}/NO_PON")
        def pon_tbi      = params.panel_of_normals  ? file("${params.panel_of_normals}.tbi", checkIfExists: true)  : file("${projectDir}/NO_PON_TBI")

        MUTECT2_CALL(
            paired_ch,
            ref_bundle_ch,
            PREPARE_BED.out.bed.map { bed, bed_gz, bed_tbi -> bed },
            Channel.value([germline_arg, germline_tbi]),
            Channel.value([pon_arg, pon_tbi])
        )
        MUTECT2_LEARN_OB(MUTECT2_CALL.out.f1r2)

        def filter_in = MUTECT2_CALL.out.vcf
            .join(MUTECT2_LEARN_OB.out.priors)

        MUTECT2_FILTER(filter_in, ref_bundle_ch)

        MUTECT2_NORM(
            MUTECT2_FILTER.out.vcf.map { meta, vcf, tbi -> tuple(meta, 'mutect2', [vcf], [tbi]) },
            ref_bundle_ch
        )
        normalized_vcfs = normalized_vcfs.mix(MUTECT2_NORM.out.vcf)
    }

    // 2. Strelka2 (2.9.10 --exome)
    if (active_callers.contains('strelka2')) {
        STRELKA2_SOMATIC(
            paired_ch,
            ref_bundle_ch,
            PREPARE_BED.out.bed.map { bed, bed_gz, bed_tbi -> tuple(bed_gz, bed_tbi) }
        )
        STRELKA2_NORM(
            STRELKA2_SOMATIC.out.vcf.map { meta, snv, snv_tbi, indel, indel_tbi ->
                tuple(meta, 'strelka2', [snv, indel], [snv_tbi, indel_tbi])
            },
            ref_bundle_ch
        )
        normalized_vcfs = normalized_vcfs.mix(STRELKA2_NORM.out.vcf)
    }

    // 3. DeepSomatic (Google DeepSomatic 1.11.0 WES)
    if (active_callers.contains('deepsomatic')) {
        DEEPSOMATIC_CALL(
            paired_ch,
            ref_bundle_ch,
            PREPARE_BED.out.bed.map { bed, bed_gz, bed_tbi -> bed }
        )
        DEEPSOMATIC_NORM(
            DEEPSOMATIC_CALL.out.vcf.map { meta, vcf, tbi -> tuple(meta, 'deepsomatic', [vcf], [tbi]) },
            ref_bundle_ch
        )
        normalized_vcfs = normalized_vcfs.mix(DEEPSOMATIC_NORM.out.vcf)
    }

    // Group all normalized caller VCFs per sample
    def grouped_ch = normalized_vcfs
        .map { meta, caller, vcf, tbi -> tuple(meta, "${caller}=${vcf.name}", vcf) }
        .groupTuple(by: 0)
        .map { meta, specs, vcfs -> tuple(meta, specs.join(','), vcfs) }

    def harmonize_script = file("${projectDir}/scripts/harmonize_ensemble_vcf.py", checkIfExists: true)
    def benchmark_script = file("${projectDir}/scripts/benchmark_callers.py", checkIfExists: true)

    ENSEMBLE_MERGE(grouped_ch, Channel.value(harmonize_script))

    def truth_file    = params.truth_vcf    ? file(params.truth_vcf, checkIfExists: true)    : file("${projectDir}/NO_TRUTH")
    def germline_file = params.germline_vcf ? file(params.germline_vcf, checkIfExists: true) : file("${projectDir}/NO_GERMLINE_TRUTH")

    def bench_in = grouped_ch
        .join(ENSEMBLE_MERGE.out.vcf)
        .map { meta, specs, vcfs, modern_ens, legacy_ens ->
            tuple(meta, specs, vcfs, modern_ens, legacy_ens)
        }

    BENCHMARK_CALLERS(
        bench_in,
        Channel.value(benchmark_script),
        Channel.value(truth_file),
        Channel.value(germline_file)
    )

    emit:
    ensemble_vcf     = ENSEMBLE_MERGE.out.vcf
    benchmark_report = BENCHMARK_CALLERS.out.report
}
