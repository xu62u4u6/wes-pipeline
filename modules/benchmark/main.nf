process BENCHMARK_CALLERS {
    tag "${meta.id}"
    label 'process_low'
    publishDir "${params.outdir}/benchmark", mode: 'copy'

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), val(caller_specs), path(vcfs), path(modern_ens), path(legacy_ens)
    path benchmark_script
    path truth_vcf
    path germline_vcf

    output:
    tuple val(meta), path("${meta.id}.caller_comparison.md"), path("${meta.id}.caller_comparison.tsv"), emit: report

    script:
    def truth_opt    = truth_vcf.name    != 'NO_TRUTH'          ? "--truth-vcf ${truth_vcf}" : ""
    def germline_opt = germline_vcf.name != 'NO_GERMLINE_TRUTH' ? "--germline-vcf ${germline_vcf}" : ""
    """
    python3 ${benchmark_script} \\
        --sample-id "${meta.id}" \\
        --caller-vcfs "${caller_specs}" \\
        --modern-ensemble "${modern_ens}" \\
        --legacy-ensemble "${legacy_ens}" \\
        --min-dp ${params.min_dp} \\
        --min-ad ${params.min_ad} \\
        --min-af ${params.min_af} \\
        ${truth_opt} \\
        ${germline_opt} \\
        --out-md "${meta.id}.caller_comparison.md" \\
        --out-tsv "${meta.id}.caller_comparison.tsv"
    """
}
