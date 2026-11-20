@isTest
private class InvoiceServiceTest {
    @isTest
    static void valorZeroDaErro() {
        Account a = new Account(Name = 'Teste');
        insert a;
        Invoice__c f = new Invoice__c(Account__c = a.Id, Valor__c = 0);
        Database.SaveResult r = Database.insert(f, false);
        System.assert(!r.isSuccess());
    }
}
