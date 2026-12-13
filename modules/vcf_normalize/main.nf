process VCF_NORMALIZE {
    tag "${meta.id}:${caller}"
    label 'process_low'
    publishDir "${params.outdir}/normalized", mode: 'copy'

    container 'staphb/bcftools:1.21'

    input:
    tuple val(meta), val(caller), path(vcfs), path(tbis)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)

    output:
    tuple val(meta), val(caller), path("${meta.id}.${caller}.canonical.vcf.gz"), path("${meta.id}.${caller}.canonical.vcf.gz.tbi"), emit: vcf

    script:
    def vcf_list = vcfs instanceof List ? vcfs.join(' ') : vcfs
    def count = vcfs instanceof List ? vcfs.size() : 1
    """
    if [ ${count} -gt 1 ]; then
        bcftools concat -a -Oz -o combined.vcf.gz ${vcf_list}
    else
        bcftools view -Oz -o combined.vcf.gz ${vcf_list}
    fi

    bcftools norm \\
        -f ${ref_fasta} \\
        -m -any \\
        --check-ref w \\
        combined.vcf.gz \\
        -Oz -o norm.vcf.gz

    bcftools sort norm.vcf.gz -Oz -o ${meta.id}.${caller}.canonical.vcf.gz
    bcftools index -t ${meta.id}.${caller}.canonical.vcf.gz
    """
}
