process DEEPSOMATIC_CALL {
    tag "${meta.id}"
    label 'process_high'
    publishDir "${params.outdir}/deepsomatic", mode: 'copy'

    container 'google/deepsomatic:1.11.0'

    input:
    tuple val(meta), path(tumor_bam), path(tumor_bai), path(normal_bam), path(normal_bai)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)
    path target_bed

    output:
    tuple val(meta), path("${meta.id}.deepsomatic.vcf.gz"), path("${meta.id}.deepsomatic.vcf.gz.tbi"), emit: vcf

    script:
    """
    export HOME=\$PWD
    mkdir -p "\$PWD/tmp_ds"
    run_deepsomatic \\
        --model_type=WES \\
        --ref=${ref_fasta} \\
        --reads_normal=${normal_bam} \\
        --reads_tumor=${tumor_bam} \\
        --regions=${target_bed} \\
        --output_vcf=${meta.id}.deepsomatic.vcf.gz \\
        --sample_name_normal=${meta.normal_id} \\
        --sample_name_tumor=${meta.tumor_id} \\
        --num_shards=${task.cpus} \\
        --intermediate_results_dir="\$PWD/tmp_ds"
    rm -rf "\$PWD/tmp_ds"
    """
}
