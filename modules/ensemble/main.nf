process ENSEMBLE_MERGE {
    tag "${meta.id}"
    label 'process_low'
    publishDir "${params.outdir}/ensemble", mode: 'copy'

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), val(caller_specs), path(vcfs)
    path harmonize_script

    output:
    tuple val(meta), path("${meta.id}.modern_ensemble.vcf"), path("${meta.id}.legacy_ensemble.vcf"), emit: vcf

    script:
    """
    python3 ${harmonize_script} \\
        --caller-vcfs "${caller_specs}" \\
        --tumor-id "${meta.tumor_id}" \\
        --normal-id "${meta.normal_id}" \\
        --min-dp ${params.min_dp} \\
        --min-ad ${params.min_ad} \\
        --min-af ${params.min_af} \\
        --min-callers ${params.min_callers} \\
        --output "${meta.id}.modern_ensemble.vcf" \\
        --legacy-output "${meta.id}.legacy_ensemble.vcf"
    """
}
