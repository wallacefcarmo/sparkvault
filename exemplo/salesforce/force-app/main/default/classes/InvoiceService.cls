public with sharing class InvoiceService {
    public static void validar(List<Invoice__c> faturas) {
        for (Invoice__c f : faturas) {
            if (f.Valor__c == null || f.Valor__c <= 0) {
                f.Valor__c.addError('Valor precisa ser maior que zero.');
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Invoice__c> abertas(Id accountId) {
        return [SELECT Id, Name, Valor__c, Status__c FROM Invoice__c WHERE Account__c = :accountId AND Status__c = 'Aberta'];
    }
}
