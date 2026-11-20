trigger InvoiceTrigger on Invoice__c (before insert, before update) {
    InvoiceService.validar(Trigger.new);
}
