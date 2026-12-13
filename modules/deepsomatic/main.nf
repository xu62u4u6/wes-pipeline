process DEEPSOMATIC_CALL {
    tag "${meta.id}"
    label 'process_high'
    publishDir "${params.outdir}/deepsomatic", mode: 'copy'

    container { params.use_gpu ? 'google/deepsomatic:1.11.0-gpu' : 'google/deepsomatic:1.11.0' }
    containerOptions {
        if (!params.use_gpu) return ''
        def wsl = new File('/usr/lib/wsl/lib').exists()
        return wsl
            ? '--gpus all -v /usr/lib/wsl:/usr/lib/wsl:ro -e LD_LIBRARY_PATH=/usr/lib/wsl/lib:/usr/local/nvidia/lib:/usr/local/nvidia/lib64'
            : '--gpus all'
    }

    input:
    tuple val(meta), path(tumor_bam), path(tumor_bai), path(normal_bam), path(normal_bai)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)
    path target_bed

    output:
    tuple val(meta), path("${meta.id}.deepsomatic.vcf.gz"), path("${meta.id}.deepsomatic.vcf.gz.tbi"), emit: vcf

    script:
    def cv_extra = params.deepsomatic_call_args ? "--call_variants_extra_args=\"${params.deepsomatic_call_args}\"" : ""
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
        ${cv_extra} \\
        --intermediate_results_dir="\$PWD/tmp_ds"
    rm -rf "\$PWD/tmp_ds"
    """
}
